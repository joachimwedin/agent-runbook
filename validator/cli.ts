import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checkHistory } from './history.ts'
import { checkRunbooks } from './validate.ts'

const USAGE = `Usage: validate <folder>

Checks every runbook JSON file in the folder against schema/runbook.schema.json and the writing rules,
nested links included, and each runbook's history beside it (<name>.log.jsonl and <name>.out/) against
schema/log.schema.json. Problems are listed file by file on stderr; lines starting with "warning:" are advice
and do not fail the check. Exits 0 when no problems remain, 1 when some do, 2 on bad usage.`

const folder = process.argv[2]
if (process.argv.length !== 3 || !isFolder(folder)) {
  console.error(USAGE)
  process.exit(2)
}

const entries = readdirSync(folder, { withFileTypes: true })
const names = entries.filter((e) => e.isFile() && e.name.endsWith('.json')).map((e) => e.name).sort()
if (names.length === 0) {
  console.error(`${folder}: no .json files`)
  process.exit(1)
}

const books: Record<string, unknown> = {}
const unreadable: string[] = []
const unreadableNames = new Set<string>()
for (const name of names) {
  try {
    books[name] = JSON.parse(readFileSync(join(folder, name), 'utf8'))
  } catch (e) {
    unreadable.push(`${name}: ${(e as Error).message}`)
    unreadableNames.add(name)
  }
}

// A runbook that doesn't parse is reported once, so its history is left out rather than reported as orphaned.
const ownerReadable = (file: string) => !unreadableNames.has(file.replace(/(\.log\.jsonl|\.out)$/, '.json'))
const logs = Object.fromEntries(
  entries
    .filter((e) => e.isFile() && e.name.endsWith('.log.jsonl') && ownerReadable(e.name))
    .map((e) => [e.name, readFileSync(join(folder, e.name), 'utf8')]),
)
const outs = Object.fromEntries(
  entries
    .filter((e) => e.isDirectory() && e.name.endsWith('.out') && ownerReadable(e.name))
    .map((e) => [e.name, readdirSync(join(folder, e.name))]),
)

const { problems, warnings } = checkRunbooks(books)
const all = [...unreadable, ...problems, ...checkHistory(books, logs, outs)]
for (const w of warnings) console.log(`warning: ${w}`)
for (const p of all) console.error(p)
if (all.length === 0) console.log(`ok: ${Object.keys(books).length} runbooks`)
process.exit(all.length ? 1 : 0)

function isFolder(path: string | undefined): path is string {
  try {
    return path !== undefined && statSync(path).isDirectory()
  } catch {
    return false
  }
}
