import { randomUUID } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

// A file name that names a JSON file directly inside the folder.
export const isRunbookName = (name: string) => /^[^/\\]+\.json$/.test(name) && basename(name) === name && !name.startsWith('.')

// The parts of a runbook the folder needs to tell it from any other JSON file.
export const looksLikeRunbook = (v: unknown): v is { title: string; sections: unknown[] } =>
  typeof v === 'object' && v !== null && typeof (v as { title?: unknown }).title === 'string' &&
  Array.isArray((v as { sections?: unknown }).sections)

// The runbooks folder: one JSON file per runbook. Files that don't parse or lack title and sections are ignored.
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

  // Writes through a fresh temporary file, so neither a crash nor an overlapping write leaves a half-written runbook.
  async write(name: string, runbook: unknown): Promise<void> {
    const temporary = join(this.path, `.${name}.${randomUUID()}.tmp`)
    await writeFile(temporary, JSON.stringify(runbook, null, 2) + '\n')
    await rename(temporary, join(this.path, name))
  }

  // Calls `onChange` with the file name whenever a JSON file is added, changed or removed.
  watch(onChange: (name: string) => void): FSWatcher {
    const pending = new Map<string, NodeJS.Timeout>()
    return watch(this.path, (_event, name) => {
      if (!name || !isRunbookName(name)) return
      clearTimeout(pending.get(name))
      pending.set(name, setTimeout(() => (pending.delete(name), onChange(name)), 50))
    })
  }
}
