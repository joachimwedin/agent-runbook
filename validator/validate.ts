import { Ajv, type ErrorObject } from 'ajv'
import { parseRunbookLink } from '../schema/links.ts'
import schema from '../schema/runbook.schema.json' with { type: 'json' }

export interface CheckResult {
  problems: string[]
  warnings: string[]
}

const validateSchema = new Ajv({ allErrors: true, discriminator: true, verbose: true }).compile(schema)

const ROLES = ['agent', 'human', 'runbook']
const RICH_KEYS = { work: ['do', 'ex', 'no'], runbook: ['do'] }
const HTML_TAG = /<\/?(a|b|i|u|em|strong|code|br|p|div|span|ul|ol|li|pre|h[1-6]|img|table|script|style)\b[^>]*>/i
const NUMBERED = /^\s*(step\s+)?\d+(\.\d+)*[.):]?\s/i
const VAGUE_EXPECT = /\bit works\b/i
const VAGUE_FIX = /^\s*try again\.?\s*$/i
const CODE = /`[^`]*`/g
const LINK = /\[[^\]]+\]\(([^)\s]+)\)/g
const BARE_URL = /\bhttps?:\/\//i
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*\.json$/
const WORD = /[a-z0-9]+/g
const STOP_WORDS = new Set(
  'a an and are as at be by for from get got has have in into is it its of on or so that the then this to was with'.split(' '),
)

type Json = Record<string, unknown>
// Every runbook of the folder, keyed by file name.
type Books = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

// Checks every runbook of one folder, keyed by file name, against the schema and the writing rules.
export function checkRunbooks(books: Books): CheckResult {
  const result: CheckResult = { problems: [], warnings: [] }
  const names = Object.keys(books).sort()
  for (const name of names) {
    const one = checkRunbook(books[name], books)
    result.problems.push(...one.problems.map((m) => `${name}: ${m}`))
    result.warnings.push(...one.warnings.map((m) => `${name}: ${m}`))
    if (!KEBAB.test(name)) {
      result.warnings.push(`${name}: name the file after the title in kebab case, e.g. react-repo-setup.json`)
    }
  }
  result.problems.push(...checkLinks(names, books))
  return result
}

function checkRunbook(data: unknown, books: Books): CheckResult {
  const result: CheckResult = { problems: [], warnings: [] }
  if (!isObject(data)) {
    result.problems.push('the file must hold one object with title, summary, sections, done and opened')
    return result
  }
  if (!validateSchema(data)) result.problems.push(...unique(validateSchema.errors!.map((e) => describe(e, data))))
  checkPlainText(data.title, 'title', result)
  checkPlainText(data.summary, 'summary', result)
  if (list(data.sections).length === 0) return result
  list(data.sections).forEach((section, i) => checkSection(section, i, books, result))
  checkDone(data, result)
  return result
}

function checkSection(section: unknown, i: number, books: Books, result: CheckResult) {
  if (!isObject(section)) return
  const where = sectionName(section, i)
  if (isText(section.n)) {
    if (NUMBERED.test(section.n)) result.problems.push(`${where}: the name starts with a number; numbers are generated`)
    if (section.n.trim().split(/\s+/).length > 3) result.warnings.push(`${where}: the name has more than 3 words`)
  }
  checkPlainText(section.n, `${where} n`, result)
  checkPlainText(section.s, `${where} s`, result)
  if (isText(section.s)) {
    if (section.s.includes('`')) {
      result.problems.push(`${where} s: backticks show as-is in the index; write plain text`)
    }
    if (section.s.length > 50) {
      result.warnings.push(`${where} s: the summary is ${section.s.length} characters; aim for under 50`)
    }
  }
  checkRichText(section.y, `${where} y`, books, result)
  if (isText(section.y) && isText(section.s) && repeats(section.y, section.s)) {
    result.warnings.push(`${where} y: repeats the summary; say why the section exists and why it comes here`)
  }
  list(section.steps).forEach((step, j) => checkStep(step, `step ${i + 1}.${j + 1}`, books, result))
}

// A reason repeats the summary when most of its content words are already in it.
function repeats(reason: string, summary: string): boolean {
  const words = (text: string) => (text.toLowerCase().match(WORD) ?? []).filter((w) => !STOP_WORDS.has(w))
  const own = words(reason)
  const said = new Set(words(summary))
  return own.length > 0 && own.filter((w) => said.has(w)).length / own.length > 0.5
}

function checkStep(step: unknown, where: string, books: Books, result: CheckResult) {
  if (!isObject(step) || !ROLES.includes(step.w as string)) return
  checkPlainText(step.t, `${where} t`, result)
  const richKeys = step.w === 'runbook' ? RICH_KEYS.runbook : RICH_KEYS.work
  for (const key of richKeys) checkRichText(step[key], `${where} ${key}`, books, result)
  if (step.w === 'runbook') checkText(step.rb, `${where} rb`, result)
  if (isText(step.t)) {
    if (NUMBERED.test(step.t)) result.problems.push(`${where}: the title starts with a number; ids are generated`)
    if (step.t.length > 50) result.warnings.push(`${where}: the title is ${step.t.length} characters; aim for under 50`)
  }
  if (typeof step.ex === 'string' && VAGUE_EXPECT.test(step.ex)) {
    result.warnings.push(`${where} ex: says "it works"; name something observable`)
  }
  if (typeof step.no === 'string' && VAGUE_FIX.test(step.no)) {
    result.warnings.push(`${where} no: only says "try again"; name the likely failure and its fix`)
  }
  if ([step.c].flat().some((c) => typeof c === 'string' && c.includes('\n'))) {
    result.problems.push(`${where} c: one command per entry; split the lines into a list`)
  }
}

function checkText(value: unknown, where: string, result: CheckResult) {
  if (!isText(value)) return
  if (HTML_TAG.test(value.replace(CODE, ''))) {
    result.problems.push(`${where}: contains HTML; use backticks for code and plain text otherwise`)
  }
  if ((value.match(/`/g) ?? []).length % 2) {
    result.warnings.push(`${where}: an odd number of backticks; one will show as a stray \``)
  }
}

// Title, summary, section names and summaries and step titles show as written, links included.
function checkPlainText(value: unknown, where: string, result: CheckResult) {
  checkText(value, where, result)
  if (isText(value) && value.replace(CODE, '').match(LINK)) {
    result.problems.push(`${where}: links show as-is here; write plain text`)
  }
}

// The app makes a link only of an http(s) URL or a runbook in the folder; anything else reaches the reader as Markdown.
function checkRichText(value: unknown, where: string, books: Books, result: CheckResult) {
  checkText(value, where, result)
  if (!isText(value)) return
  const prose = value.replace(CODE, '')
  for (const [, url] of prose.matchAll(LINK)) {
    if (/^https?:\/\/./i.test(url)) continue
    const problem = runbookLinkProblem(url, books)
    if (problem) result.problems.push(`${where}: the link to ${url} ${problem}`)
  }
  if (BARE_URL.test(prose.replace(LINK, ''))) result.warnings.push(`${where}: a bare URL; write it as [text](url)`)
}

function runbookLinkProblem(url: string, books: Books): string | null {
  const link = parseRunbookLink(url)
  if (!link) return 'is neither http(s) nor a runbook; it shows as plain text'
  if (!(link.file in books)) return `names no runbook in the folder (${link.file})`
  if (link.id !== undefined && !stepIds(books[link.file]).includes(link.id)) {
    return `names no step ${link.id} in ${link.file}`
  }
  return null
}

export const stepIds = (book: unknown): string[] =>
  list(isObject(book) ? book.sections : []).flatMap((section, i) =>
    list(isObject(section) ? section.steps : []).map((_, j) => `${i + 1}.${j + 1}`),
  )

function checkDone(data: Json, result: CheckResult) {
  if (!Array.isArray(data.done)) return
  const roles = new Map<string, unknown>()
  list(data.sections).forEach((section, i) =>
    list(isObject(section) ? section.steps : []).forEach((step, j) =>
      roles.set(`${i + 1}.${j + 1}`, isObject(step) ? step.w : undefined),
    ),
  )
  for (const id of data.done) {
    if (typeof id !== 'string') continue
    if (!roles.has(id)) result.problems.push(`done: ${id} is not a step`)
    else if (roles.get(id) === 'runbook') {
      result.problems.push(`done: ${id} is a runbook step; its state comes from the nested runbook`)
    }
  }
}

function checkLinks(names: string[], books: Books): string[] {
  const problems: string[] = []
  const parents = new Map<string, string>()
  for (const name of names) {
    const book = books[name]
    list(isObject(book) ? book.sections : []).forEach((section, i) =>
      list(isObject(section) ? section.steps : []).forEach((step, j) => {
        if (!isObject(step) || step.w !== 'runbook' || typeof step.rb !== 'string') return
        const child = step.rb
        if (!(child in books)) problems.push(`${name}: step ${i + 1}.${j + 1} rb: ${child} is not in the folder`)
        else if (parents.has(child)) {
          problems.push(`${child}: has two parents (${parents.get(child)} and ${name}); a runbook has at most one`)
        } else parents.set(child, name)
      }),
    )
  }
  for (const name of names) {
    const seen = new Set([name])
    for (let cur = parents.get(name); cur !== undefined; cur = parents.get(cur)) {
      if (seen.has(cur)) {
        problems.push(`${name}: is inside itself through ${cur}; nesting must not loop`)
        break
      }
      seen.add(cur)
    }
  }
  for (const name of names) {
    const book = books[name]
    if (parents.has(name) && isObject(book) && book.subtitle) {
      problems.push(`${name}: subtitle must be empty in a nested runbook`)
    }
  }
  return problems
}

const MISSING: Record<string, string> = {
  sections: 'must be a non-empty list',
  done: 'must be a list of step ids; start with []',
  opened: 'missing; start with null',
}

// Turns one schema error into the same wording an author sees for the writing rules.
function describe(error: ErrorObject, data: Json): string {
  const path = error.instancePath.split('/').slice(1)
  if (error.keyword === 'required') path.push(error.params.missingProperty)
  const key = path.at(-1) ?? ''
  const holder = path.length > 1 ? resolve(data, path.slice(0, -1)) : data
  const where = locate(data, path)

  if (error.keyword === 'discriminator' || key === 'w') {
    const step = error.keyword === 'discriminator' ? resolve(data, path) : holder
    const role = isObject(step) ? step.w : undefined
    const at = error.keyword === 'discriminator' ? `${where} w` : where
    return `${at}: must be "agent", "human" or "runbook", not ${JSON.stringify(role ?? null)}`
  }
  if (error.keyword === 'additionalProperties') {
    const object = resolve(data, path) as Json
    const known = Object.keys(error.parentSchema?.properties ?? {})
    const extra = Object.keys(object).filter((k) => !known.includes(k)).sort().join(', ')
    if (path.length === 0) return `unknown keys: ${extra}`
    if (path.length === 2) return `${where}: unknown keys: ${extra}`
    return `${where}: unknown keys for ${object.w} steps: ${extra}`
  }
  const cIndex = path.indexOf('c')
  if (cIndex === 4) {
    const commands = resolve(data, path.slice(0, 5))
    const at = locate(data, path.slice(0, 5))
    return Array.isArray(commands) && commands.length === 0
      ? `${at}: an empty list; leave c out when nothing runs`
      : `${at}: every command must be a non-empty string`
  }
  if (path[0] === 'done') return `done: ${MISSING.done}`
  if (key === 'opened') return error.keyword === 'required' ? `opened: ${MISSING.opened}` : 'opened: must be null or an ISO date'
  if (key === 'sections') return `sections: ${MISSING.sections}`
  if (key === 'subtitle') return 'subtitle: must be a string'
  if (key === 'steps') {
    const section = locate(data, path.slice(0, 2))
    if (error.keyword !== 'maxItems') return `${section}: steps must be a non-empty list`
    return `${section}: ${list(resolve(data, path)).length} steps; split it into sections of at most 8`
  }
  if (path.length === 2 && path[0] === 'sections') return `${where}: must be an object with n, s, y and steps`
  if (path.length === 4 && path[2] === 'steps') return `${where}: must be an object`
  if (['type', 'pattern', 'required'].includes(error.keyword)) return `${where}: must be a non-empty string`
  return `${where}: ${error.message}`
}

function resolve(data: unknown, path: string[]): unknown {
  return path.reduce<unknown>((v, k) => (isObject(v) || Array.isArray(v) ? (v as Json)[k] : undefined), data)
}

function sectionName(section: unknown, i: number): string {
  return isObject(section) && isText(section.n) ? `section ${i + 1} (${section.n})` : `section ${i + 1}`
}

// Names a JSON path the way the writing rules do: "step 2.3 ex", "section 1 (Scaffold) s", "title".
function locate(data: Json, path: string[]): string {
  if (path[0] !== 'sections' || path.length === 1) return path.join(' ')
  const i = Number(path[1])
  if (path[2] === 'steps' && path.length > 3) {
    return [`step ${i + 1}.${Number(path[3]) + 1}`, ...path.slice(4, 5)].join(' ')
  }
  return [sectionName(list(data.sections)[i], i), ...path.slice(2, 3)].join(' ')
}

function unique(messages: string[]): string[] {
  return [...new Set(messages)]
}
