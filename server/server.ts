import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize, sep } from 'node:path'
import { isRunbookName, looksLikeRunbook, RunbookFolder } from './runbook-folder.ts'

export const DEFAULT_PORT = 2665
const HOST = '127.0.0.1'

export interface ServerOptions {
  // Absolute path of the runbooks folder.
  dir: string
  // Folder of the built app (`dist/`).
  appDir: string
  // Absolute path of the user's home folder, written as `~` in the folder's label.
  home: string
  // 0 picks a free port, for tests.
  port: number
}

export interface RunningServer {
  url: string
  close(): Promise<void>
}

export class PortInUseError extends Error {
  readonly port: number

  constructor(port: number) {
    super(`Port ${port} on ${HOST} is already in use`)
    this.port = port
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/**
 * Serves the app and its runbooks folder on 127.0.0.1:
 * - `GET /api/runbooks` returns `{folder, label, runbooks}`: the folder's absolute path, that path with a leading home
 *   folder written as `~`, and every runbook by file name.
 * - `GET /api/runbooks/<file>` returns one runbook; `PUT` replaces an existing one with the JSON body.
 * - `GET /api/events` is a server-sent event stream with one `change` event, `{"file": ...}`, per file changed.
 * - Any other GET is a file of the built app, or else `index.html`, which routes by path; a missing file under
 *   `/assets/` answers 404.
 * Rejects with PortInUseError when the port is taken; it never moves to another port.
 */
export async function startServer({ dir, appDir, home, port }: ServerOptions): Promise<RunningServer> {
  const folder = new RunbookFolder(dir)
  const label = homeAsTilde(folder.path, home)
  const streams = new Set<ServerResponse>()
  const watcher = folder.watch((file) => {
    for (const res of streams) res.write(`event: change\ndata: ${JSON.stringify({ file })}\n\n`)
  })

  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => send(res, 500, String(e)))
  })

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const actualPort = (server.address() as AddressInfo).port
    if (![`${HOST}:${actualPort}`, `localhost:${actualPort}`].includes(req.headers.host ?? '')) {
      return send(res, 403, 'Open the app at http://localhost:' + actualPort)
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname === '/api/events') return openStream(res)
    if (url.pathname === '/api/runbooks' && req.method === 'GET') {
      return sendJson(res, { folder: folder.path, label, runbooks: await folder.list() })
    }
    if (url.pathname.startsWith('/api/runbooks/')) return runbook(decodePath(url.pathname.slice(14)), req, res)
    if (url.pathname.startsWith('/api/')) return send(res, 404, 'Not found')
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed')
    return appFile(url.pathname, res)
  }

  async function runbook(name: string, req: IncomingMessage, res: ServerResponse) {
    if (!isRunbookName(name)) return send(res, 400, 'Not a runbook file name')
    const current = await folder.read(name)
    if (current === undefined) return send(res, 404, `No runbook ${name}`)
    if (req.method === 'GET') return sendJson(res, current)
    if (req.method !== 'PUT') return send(res, 405, 'Method not allowed')
    let body: unknown
    try {
      body = JSON.parse(await readBody(req))
    } catch {
      return send(res, 400, 'The body must be JSON')
    }
    if (!looksLikeRunbook(body)) return send(res, 400, 'The body must be a runbook with title and sections')
    await folder.write(name, body)
    res.writeHead(204).end()
  }

  function openStream(res: ServerResponse) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    res.write(': connected\n\n')
    streams.add(res)
    res.on('close', () => streams.delete(res))
  }

  async function appFile(pathname: string, res: ServerResponse) {
    const path = join(appDir, normalize(pathname))
    if (!path.startsWith(appDir + sep)) return send(res, 404, 'Not found')
    if (await sendFile(res, path)) return
    if (pathname.startsWith('/assets/')) return send(res, 404, 'Not found')
    if (!(await sendFile(res, join(appDir, 'index.html')))) send(res, 503, 'The app is not built: run `npm run build`')
  }

  async function sendFile(res: ServerResponse, path: string): Promise<boolean> {
    let data: Buffer
    try {
      data = await readFile(path)
    } catch {
      return false
    }
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(data)
    return true
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', (e: NodeJS.ErrnoException) => {
      watcher.close()
      reject(e.code === 'EADDRINUSE' ? new PortInUseError(port) : e)
    })
    server.listen(port, HOST, resolve)
  })

  return {
    url: `http://${HOST}:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((resolve) => {
        watcher.close()
        for (const res of streams) res.end()
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

function send(res: ServerResponse, status: number, text: string) {
  if (res.headersSent) return void res.destroy()
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(text)
}

function sendJson(res: ServerResponse, data: unknown) {
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

function homeAsTilde(path: string, home: string): string {
  if (path === home) return '~'
  return path.startsWith(home + sep) ? '~' + path.slice(home.length) : path
}

// A malformed escape yields '', which no runbook is named.
function decodePath(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return ''
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}
