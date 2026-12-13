import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DEFAULT_PORT, PortInUseError, startServer } from './server.ts'

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const dirSetting = process.env.RUNBOOKS_DIR
if (!dirSetting) fail('Set RUNBOOKS_DIR to the folder that holds the runbook JSON files.')
const dir = resolve(dirSetting!)
if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) fail(`RUNBOOKS_DIR is not a folder: ${dir}`)

// PORT exists so tests and the skill's browser check can run beside the always-on server.
const port = process.env.PORT ? Number(process.env.PORT) : DEFAULT_PORT
if (!Number.isInteger(port) || port < 0 || port > 65535) fail(`PORT is not a port number: ${process.env.PORT}`)

try {
  const server = await startServer({ dir, appDir: join(import.meta.dirname, '..', 'dist'), home: homedir(), port })
  console.log(`Runbooks from ${dir} at ${server.url.replace('127.0.0.1', 'localhost')}`)
  const stop = () => server.close().then(() => process.exit(0))
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
} catch (e) {
  if (e instanceof PortInUseError) {
    fail(`${e.message}. Another runbook server is probably running: open http://localhost:${e.port}, or stop it first.`)
  }
  throw e
}
