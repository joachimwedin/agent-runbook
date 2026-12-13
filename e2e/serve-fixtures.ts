import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_PORT, startServer } from '../server/server.ts'

// Serves a throwaway copy of the fixtures, so tests never change the files in the repo.
// The temp folder stands in for home, so the root page shows the folder as ~/runbooks.
const home = mkdtempSync(join(tmpdir(), 'runbook-e2e-'))
const dir = join(home, 'runbooks')
cpSync(join(import.meta.dirname, '..', 'fixtures', 'runbooks'), dir, { recursive: true })
const server = await startServer({
  dir,
  appDir: join(import.meta.dirname, '..', 'dist'),
  home,
  port: DEFAULT_PORT,
})
console.log(`Serving ${dir} at ${server.url}`)
