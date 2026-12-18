import { checkLine, checkRunbooks, outName, stepIds } from './checks.mjs'
import { isRunbookName, type RunbookFolder } from './runbook-folder.ts'

// The protocol versions this endpoint speaks, newest first; a client asking for another gets the newest.
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26']
const EVENTS = ['did', 'failed', 'recovered', 'checked', 'note']
const SERVER_INFO = { name: 'agent-runbook', version: '1.0.0' }

type Json = Record<string, unknown>
interface Request {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Json
}
// What a JSON-RPC request answers: a result, or an error with its code. A notification answers nothing.
export type McpReply = { status: 202 } | { status: 200 | 400; body: Json }

interface StepView {
  id: string
  section: string
  why: string
  step: Json
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (value: unknown) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] })
const refusal = (message: string) => ({ ...text(message), isError: true })

class Refused extends Error {}

const FILE = { type: 'string', description: 'The runbook file name, e.g. react-repo-setup.json' }
const TOOLS = [
  {
    name: 'list_runbooks',
    description: 'Lists every runbook in the folder: file name, title, steps done of all, and the next unticked step.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_runbook',
    description: 'Returns one runbook as stored, with its history: every event recorded on its steps, oldest first.',
    inputSchema: { type: 'object', properties: { file: FILE }, required: ['file'], additionalProperties: false },
  },
  {
    name: 'next_step',
    description:
      'Returns the first step that is not ticked, with its id, section, why, and the step itself (t, w, do, c, ex, no, rb). ' +
      'A runbook step (w "runbook") means: run the runbook its rb names first; it ticks itself when that one is finished.',
    inputSchema: { type: 'object', properties: { file: FILE }, required: ['file'], additionalProperties: false },
  },
  {
    name: 'log_event',
    description:
      'Records one event in the history of a step: did (ran a command or made a change), failed, recovered, checked ' +
      '(checked a result, with the evidence) or note. Long output goes in output, saved as a file the event names. ' +
      'Never put a secret in a note or output.',
    inputSchema: {
      type: 'object',
      properties: {
        file: FILE,
        step: { type: 'string', description: 'The step id, e.g. 2.3' },
        event: { type: 'string', enum: EVENTS },
        note: { type: 'string', description: 'A few plain words with the evidence, e.g. "HTTP 200 from /health"' },
        session: { type: 'string', description: 'Your session id, so the history shows who did it' },
        output: { type: 'string', description: 'Optional output longer than a line or two' },
      },
      required: ['file', 'step', 'event', 'note', 'session'],
      additionalProperties: false,
    },
  },
  {
    name: 'tick_step',
    description:
      'Ticks a step as done. Refused unless the step\'s latest event is "checked": record the evidence with log_event first. ' +
      'Runbook steps tick themselves when their nested runbook is finished.',
    inputSchema: {
      type: 'object',
      properties: { file: FILE, step: { type: 'string', description: 'The step id, e.g. 2.3' } },
      required: ['file', 'step'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_runbook',
    description:
      'Saves a new runbook after checking it against the schema and the writing rules, together with every runbook ' +
      'already in the folder. Refused with the list of problems, or when the file exists. Warnings come back as advice.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'A new file name: the title in kebab case plus .json' },
        runbook: { type: 'object', description: 'The runbook: title, subtitle, summary, sections, done [], opened null' },
      },
      required: ['file', 'runbook'],
      additionalProperties: false,
    },
  },
]

// Answers one JSON-RPC message of the Model Context Protocol over HTTP: initialize, ping, tools/list and tools/call.
export async function answerMcp(message: unknown, folder: RunbookFolder): Promise<McpReply> {
  if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return { status: 400, body: rpcError(null, -32600, 'Expected one JSON-RPC 2.0 request') }
  }
  const request = message as unknown as Request
  if (request.id === undefined) return { status: 202 }
  const id = request.id
  const params = isObject(request.params) ? request.params : {}
  switch (request.method) {
    case 'initialize': {
      const asked = params.protocolVersion
      const protocolVersion = typeof asked === 'string' && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0]
      return ok(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: SERVER_INFO })
    }
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, { tools: TOOLS })
    case 'tools/call': {
      const name = params.name
      const args = isObject(params.arguments) ? params.arguments : {}
      if (typeof name !== 'string' || !TOOLS.some((t) => t.name === name)) {
        return { status: 200, body: rpcError(id, -32602, `Unknown tool ${String(name)}`) }
      }
      try {
        return ok(id, text(await callTool(name, args, folder)))
      } catch (e) {
        if (e instanceof Refused) return ok(id, refusal(e.message))
        throw e
      }
    }
    default:
      return { status: 200, body: rpcError(id, -32601, `Unknown method ${request.method}`) }
  }
}

async function callTool(name: string, args: Json, folder: RunbookFolder): Promise<unknown> {
  if (name === 'list_runbooks') return listRunbooks(folder)
  if (name === 'create_runbook') return createRunbook(args, folder)
  const file = fileArg(args)
  const runbook = await folder.read(file)
  if (runbook === undefined) throw new Refused(`No runbook ${file} in the folder`)
  if (name === 'get_runbook') return { runbook, history: await folder.history(file) }
  if (name === 'next_step') return (await nextStep(file, runbook, folder)) ?? `${file} is finished: every step is ticked.`
  if (name === 'log_event') return logEvent(file, runbook, args, folder)
  return tickStep(file, runbook, args, folder)
}

async function listRunbooks(folder: RunbookFolder) {
  const books = await folder.list()
  return Promise.all(
    Object.entries(books).map(async ([file, book]) => {
      const steps = views(book)
      const next = await nextStep(file, book, folder, books)
      return {
        file,
        title: (book as { title: string }).title,
        done: steps.filter((s) => isDone(s, book, books)).length,
        steps: steps.length,
        next: next === undefined ? null : `${next.id} ${String(next.step.t)}`,
      }
    }),
  )
}

async function nextStep(file: string, book: unknown, folder: RunbookFolder, books?: Record<string, unknown>) {
  const all = books ?? (await folder.list())
  for (const view of views(book)) {
    if (!isDone(view, book, all)) return { file, ...view }
  }
  return undefined
}

async function logEvent(file: string, book: unknown, args: Json, folder: RunbookFolder) {
  const [step, event, note, session] = ['step', 'event', 'note', 'session'].map((key) => {
    if (typeof args[key] !== 'string') throw new Refused(`${key}: required text`)
    return args[key] as string
  })
  const output = args.output
  if (output !== undefined && (typeof output !== 'string' || output.trim() === '')) {
    throw new Refused('output: leave it out, or give the output as text')
  }
  const at = new Date()
  const out = typeof output === 'string' ? outName(step, event, at, await folder.outFiles(file)) : undefined
  const line = JSON.stringify({ at: at.toISOString().replace(/\.\d+Z$/, 'Z'), step, event, note, session, out })
  const stem = file.slice(0, -'.json'.length)
  const problems = checkLine(line, file, stepIds(book), `${stem}.out`, out ? [out] : [])
  if (problems.length > 0) throw new Refused(problems.map((p) => `${step} ${event}: ${p}`).join('\n'))
  if (out !== undefined) await folder.writeOutput(file, out, output as string)
  await folder.append(file, line)
  return JSON.parse(line) as unknown
}

async function tickStep(file: string, book: unknown, args: Json, folder: RunbookFolder) {
  const step = args.step
  if (typeof step !== 'string') throw new Refused('step: required text')
  const view = views(book).find((v) => v.id === step)
  if (view === undefined) throw new Refused(`${file} has no step ${step}`)
  if (view.step.w === 'runbook') {
    throw new Refused(`${step} is a runbook step: it ticks itself when ${String(view.step.rb)} is finished`)
  }
  const events = (await folder.history(file)).filter((e) => (e as Json).step === step)
  const latest = events.at(-1) as Json | undefined
  if (latest?.event !== 'checked') {
    throw new Refused(`${step}: its latest event is ${latest ? `"${String(latest.event)}"` : 'missing'}; record "checked" with the evidence first`)
  }
  // Read again just before writing: the owner may have ticked steps in the app meanwhile.
  const current = (await folder.read(file)) as Json | undefined
  if (current === undefined) throw new Refused(`No runbook ${file} in the folder`)
  const done = list(current.done).filter((d): d is string => typeof d === 'string')
  if (!done.includes(step)) await folder.write(file, { ...current, done: [...done, step] })
  return `${step} ${String(view.step.t)} is ticked.`
}

async function createRunbook(args: Json, folder: RunbookFolder) {
  const file = fileArg(args)
  if (await folder.has(file)) throw new Refused(`${file} already exists; choose another name`)
  const runbook = args.runbook
  if (!isObject(runbook)) throw new Refused('runbook: required object')
  const books = await folder.list()
  const before = new Set(checkRunbooks(books).problems)
  const { problems, warnings } = checkRunbooks({ ...books, [file]: runbook })
  // Only the problems the new runbook brings, in its own file or in another, such as a second parent for a child.
  const own = problems.filter((p) => !before.has(p))
  if (own.length > 0) throw new Refused(['Not saved. Fix these and call create_runbook again:', ...own].join('\n'))
  await folder.write(file, runbook)
  const advice = warnings.filter((w) => w.startsWith(`${file}:`))
  return [`Saved ${file}.`, ...advice.map((w) => `warning: ${w}`)].join('\n')
}

function fileArg(args: Json): string {
  const file = args.file
  if (typeof file !== 'string' || !isRunbookName(file)) throw new Refused('file: a runbook file name such as react-repo-setup.json')
  return file
}

// Every step of a runbook with its id and its section, in order.
function views(book: unknown): StepView[] {
  return list(isObject(book) ? book.sections : []).flatMap((section, i) =>
    list(isObject(section) ? section.steps : []).map((step, j) => ({
      id: `${i + 1}.${j + 1}`,
      section: isObject(section) ? String(section.n) : '',
      why: isObject(section) ? String(section.y) : '',
      step: isObject(step) ? step : {},
    })),
  )
}

// A work step is done when ticked; a runbook step when every step of its nested runbook is done.
function isDone(view: StepView, book: unknown, books: Record<string, unknown>, seen = new Set<unknown>()): boolean {
  if (view.step.w !== 'runbook') return list(isObject(book) ? book.done : []).includes(view.id)
  const child = books[String(view.step.rb)]
  if (child === undefined || seen.has(child)) return false
  seen.add(child)
  for (const inner of views(child)) if (!isDone(inner, child, books, new Set(seen))) return false
  return views(child).length > 0
}

const ok = (id: Request['id'], result: unknown): McpReply => ({ status: 200, body: { jsonrpc: '2.0', id, result } })
const rpcError = (id: Request['id'] | null, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })
