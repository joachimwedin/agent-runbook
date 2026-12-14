import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { checkLine, outName } from './history.ts'
import { stepIds } from './validate.ts'

const USAGE = `Usage: log <runbook.json> <step> <event> <note> [--out] [--session <id>]

Appends one event to the runbook's history, <name>.log.jsonl beside it, after checking it against
schema/log.schema.json and the runbook's steps. <event> is did, failed, recovered, checked or note.
With --out, stdin is saved as an output file in <name>.out/ and the event names it. The session id
comes from --session, or else from CLAUDE_CODE_SESSION_ID. Prints the line it wrote. Exits 0 when
written, 1 when the event or the runbook has a problem, 2 on bad usage.`

const usage = (): never => {
  console.error(USAGE)
  process.exit(2)
}
const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

let parsed
try {
  parsed = parseArgs({ allowPositionals: true, options: { out: { type: 'boolean' }, session: { type: 'string' } } })
} catch {
  usage()
}
const { positionals, values } = parsed!
if (positionals.length !== 4 || !positionals[0].endsWith('.json')) usage()
const [path, step, event, note] = positionals
const session = values.session || process.env.CLAUDE_CODE_SESSION_ID
if (!session) usage()

let runbook: unknown
try {
  runbook = JSON.parse(readFileSync(path, 'utf8'))
} catch (e) {
  fail(`${path}: ${(e as Error).message}`)
}
const steps = stepIds(runbook)
if (steps.length === 0) fail(`${path}: not a runbook with steps`)

const stem = basename(path, '.json')
const outFolder = join(dirname(path), `${stem}.out`)
const at = new Date()
let output: string | undefined
let out: string | undefined
if (values.out) {
  output = readFileSync(0, 'utf8')
  if (output.trim() === '') fail('--out: stdin is empty; pipe the output in')
  out = outName(step, event, at, existsSync(outFolder) ? readdirSync(outFolder) : [])
}

const line = JSON.stringify({ at: at.toISOString().replace(/\.\d+Z$/, 'Z'), step, event, note, session, out })
const problems = checkLine(line, `${stem}.json`, steps, `${stem}.out`, out ? [out] : [])
if (problems.length) fail(problems.map((p) => `${step} ${event}: ${p}`).join('\n'))

if (out) {
  mkdirSync(outFolder, { recursive: true })
  writeFileSync(join(outFolder, out), output!, { flag: 'wx' })
}
const logPath = join(dirname(path), `${stem}.log.jsonl`)
const unfinished = existsSync(logPath) && !/(^|\n)$/.test(readFileSync(logPath, 'utf8'))
appendFileSync(logPath, (unfinished ? '\n' : '') + line + '\n')
console.log(line)
