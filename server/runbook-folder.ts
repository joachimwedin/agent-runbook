import { randomUUID } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { appendFile, mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'

// A file name that names a JSON file directly inside the folder.
export const isRunbookName = (name: string) => /^[^/\\]+\.json$/.test(name) && basename(name) === name && !name.startsWith('.')

// A file name an output folder may hold: no path, no leading dot.
export const isOutFileName = (name: string) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)

const LOG = /^(.+)\.log\.jsonl$/

// The fields the app needs to show an event; the validator checks the rest of schema/log.schema.json.
const looksLikeEvent = (v: unknown) => {
  if (typeof v !== 'object' || v === null) return false
  const event = v as Record<string, unknown>
  return ['at', 'step', 'event', 'note'].every((k) => typeof event[k] === 'string') &&
    !Number.isNaN(Date.parse(event.at as string)) && (event.out === undefined || typeof event.out === 'string')
}

const stem = (runbook: string) => runbook.slice(0, -'.json'.length)

// The parts of a runbook the folder needs to tell it from any other JSON file.
export const looksLikeRunbook = (v: unknown): v is { title: string; sections: unknown[] } =>
  typeof v === 'object' && v !== null && typeof (v as { title?: unknown }).title === 'string' &&
  Array.isArray((v as { sections?: unknown }).sections)

// The runbooks folder: one JSON file per runbook. Files that don't parse or lack title and sections are ignored.
// Beside `<name>.json`, its history: events in `<name>.log.jsonl`, one per line, and long output in `<name>.out/`.
export class RunbookFolder {
  readonly path: string

  constructor(path: string) {
    this.path = path
  }

  async list(): Promise<Record<string, unknown>> {
    const names = (await readdir(this.path)).filter(isRunbookName).sort()
    const entries = await Promise.all(names.map(async (name) => [name, await this.read(name)] as const))
    return Object.fromEntries(entries.filter(([, runbook]) => runbook !== undefined))
  }

  async read(name: string): Promise<unknown> {
    try {
      const data: unknown = JSON.parse(await readFile(join(this.path, name), 'utf8'))
      return looksLikeRunbook(data) ? data : undefined
    } catch {
      return undefined
    }
  }

  // The events of a runbook's log, oldest first. Lines the app can't show, such as one being written, are left out.
  async history(runbook: string): Promise<unknown[]> {
    let text: string
    try {
      text = await readFile(join(this.path, `${stem(runbook)}.log.jsonl`), 'utf8')
    } catch {
      return []
    }
    return text.split('\n').flatMap((line) => {
      try {
        const event: unknown = JSON.parse(line)
        return looksLikeEvent(event) ? [event] : []
      } catch {
        return []
      }
    })
  }

  // The history of every listed runbook that has events, keyed by runbook file name.
  async histories(runbooks: string[]): Promise<Record<string, unknown[]>> {
    const entries = await Promise.all(runbooks.map(async (name) => [name, await this.history(name)] as const))
    return Object.fromEntries(entries.filter(([, events]) => events.length > 0))
  }

  // An output file of a runbook, or undefined when it is missing or resolves outside the runbook's output folder.
  async output(runbook: string, file: string): Promise<Buffer | undefined> {
    if (!isOutFileName(file)) return undefined
    try {
      // Resolved from the runbooks folder, not through the output folder, so a linked `.out` can't point elsewhere.
      const folder = join(await realpath(this.path), `${stem(runbook)}.out`)
      const path = await realpath(join(folder, file))
      return path.startsWith(folder + sep) ? await readFile(path) : undefined
    } catch {
      return undefined
    }
  }

  // Whether a file of that name exists, runbook or not.
  async has(name: string): Promise<boolean> {
    return (await stat(join(this.path, name)).catch(() => undefined)) !== undefined
  }

  // The file names in a runbook's output folder, or none when it has no folder.
  async outFiles(runbook: string): Promise<string[]> {
    return readdir(join(this.path, `${stem(runbook)}.out`)).catch(() => [])
  }

  // Saves a new output file; refuses to overwrite one.
  async writeOutput(runbook: string, file: string, data: string): Promise<void> {
    if (!isOutFileName(file)) throw new Error(`Not an output file name: ${file}`)
    const folder = join(this.path, `${stem(runbook)}.out`)
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, file), data, { flag: 'wx' })
  }

  // Appends one event line to a runbook's log, on a line of its own even when the last one lacks its newline.
  async append(runbook: string, line: string): Promise<void> {
    const path = join(this.path, `${stem(runbook)}.log.jsonl`)
    const last = await readFile(path, 'utf8').catch(() => '')
    await appendFile(path, (last === '' || last.endsWith('\n') ? '' : '\n') + line + '\n')
  }

  // Writes through a fresh temporary file, so neither a crash nor an overlapping write leaves a half-written runbook.
  async write(name: string, runbook: unknown): Promise<void> {
    const temporary = join(this.path, `.${name}.${randomUUID()}.tmp`)
    await writeFile(temporary, JSON.stringify(runbook, null, 2) + '\n')
    await rename(temporary, join(this.path, name))
  }

  // Calls `onChange` with the runbook's file name whenever a JSON file or a log is added, changed or removed.
  watch(onChange: (name: string) => void): FSWatcher {
    const pending = new Map<string, NodeJS.Timeout>()
    return watch(this.path, (_event, changed) => {
      const name = changed?.replace(LOG, '$1.json')
      if (!name || !isRunbookName(name)) return
      clearTimeout(pending.get(name))
      pending.set(name, setTimeout(() => (pending.delete(name), onChange(name)), 50))
    })
  }
}
