import type { Runbook, Runbooks } from './model.ts'

export interface Folder {
  // Absolute path.
  path: string
  // The path with a leading home folder written as `~`.
  label: string
}

export interface Snapshot {
  // The runbooks folder, or null before the first load.
  folder: Folder | null
  runbooks: Runbooks
  error: string | null
}

const RECENT_WRITES = 8

// Saves go out one at a time, in order, and the page ignores echoes of its own writes, so no late echo undoes a tick.
export class RunbookStore {
  private snapshot: Snapshot = { folder: null, runbooks: {}, error: null }
  private readonly listeners = new Set<() => void>()
  private readonly written = new Map<string, string[]>()
  private saving: Promise<void> = Promise.resolve()

  start(): () => void {
    void this.loadAll()
    const events = new EventSource('/api/events')
    let lost = false
    events.addEventListener('change', (e) => void this.reload(JSON.parse((e as MessageEvent<string>).data).file))
    events.addEventListener('error', () => (lost = true))
    events.addEventListener('open', () => {
      if (lost) void this.loadAll()
      lost = false
    })
    return () => events.close()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): Snapshot => this.snapshot

  save(file: string, runbook: Runbook): Promise<void> {
    const text = JSON.stringify(runbook)
    this.written.set(file, [...(this.written.get(file) ?? []), text].slice(-RECENT_WRITES))
    this.set({ runbooks: { ...this.snapshot.runbooks, [file]: runbook } })
    this.saving = this.saving.then(() => this.put(file, text))
    return this.saving
  }

  private async put(file: string, text: string) {
    try {
      const res = await fetch(`/api/runbooks/${encodeURIComponent(file)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: text,
      })
      if (!res.ok) throw new Error(await res.text())
      if (this.snapshot.error) this.set({ error: null })
    } catch (e) {
      this.set({ error: `Could not save ${file}: ${(e as Error).message}` })
    }
  }

  private async loadAll() {
    try {
      const res = await fetch('/api/runbooks')
      if (!res.ok) throw new Error(await res.text())
      const { folder, label, runbooks } = (await res.json()) as { folder: string; label: string; runbooks: Runbooks }
      this.set({ folder: { path: folder, label }, runbooks, error: null })
    } catch (e) {
      this.set({ error: `Can't reach the runbook server: ${(e as Error).message}` })
    }
  }

  private async reload(file: string) {
    const res = await fetch(`/api/runbooks/${encodeURIComponent(file)}`)
    const runbooks = { ...this.snapshot.runbooks }
    if (res.status === 404) delete runbooks[file]
    else if (res.ok) {
      const text = await res.text()
      if (this.written.get(file)?.includes(JSON.stringify(JSON.parse(text)))) return
      runbooks[file] = JSON.parse(text) as Runbook
    } else return
    this.set({ runbooks })
  }

  private set(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change }
    for (const listener of this.listeners) listener()
  }
}
