import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checkRunbooks } from './validate.ts'

const USAGE = `Usage: validate <folder>

Checks every runbook JSON file in the folder against schema/runbook.schema.json and the writing rules,
nested links included. Problems are listed file by file on stderr; lines starting with "warning:" are
advice and do not fail the check. Exits 0 when no problems remain, 1 when some do, 2 on bad usage.`

const folder = process.argv[2]
if (process.argv.length !== 3 || !isFolder(folder)) {
  console.error(USAGE)
  process.exit(2)
}

const names = readdirSync(folder).filter((f) => f.endsWith('.json')).sort()
if (names.length === 0) {
  console.error(`${folder}: no .json files`)
  process.exit(1)
}

const books: Record<string, unknown> = {}
const unreadable: string[] = []
for (const name of names) {
  try {
    books[name] = JSON.parse(readFileSync(join(folder, name), 'utf8'))
  } catch (e) {
    unreadable.push(`${name}: ${(e as Error).message}`)
  }
}

const { problems, warnings } = checkRunbooks(books)
const all = [...unreadable, ...problems]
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
