import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startServer, type RunningServer } from './server.ts'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'runbooks')
const MAIN = join(import.meta.dirname, 'main.ts')

let dir: string
let appDir: string
let server: RunningServer

beforeEach(async () => {
  const root = mkdtempSync(join(tmpdir(), 'runbook-server-'))
  dir = join(root, 'runbooks')
  appDir = join(root, 'dist')
  cpSync(FIXTURES, dir, { recursive: true })
  mkdirSync(join(appDir, 'assets'), { recursive: true })
  writeFileSync(join(appDir, 'index.html'), '<!doctype html><title>Runbooks</title>')
  writeFileSync(join(appDir, 'assets', 'app.js'), 'console.log(1)')
  server = await startServer({ dir, appDir, home: root, port: 0 })
})

afterEach(async () => {
  await server.close()
  rmSync(join(dir, '..'), { recursive: true, force: true })
})

const api = (path: string, init?: RequestInit) => fetch(server.url + path, init)

async function labelFrom(other: RunningServer): Promise<string> {
  try {
    return ((await (await fetch(other.url + '/api/runbooks')).json()) as { label: string }).label
  } finally {
    await other.close()
  }
}

describe('runbooks API', () => {
  test('Given a folder with runbooks and other files When listing Then it returns every runbook and the folder path', async () => {
    // Given
    writeFileSync(join(dir, 'notes.json'), '{"note": "not a runbook"}')
    writeFileSync(join(dir, 'broken.json'), '{"title": ')
    writeFileSync(join(dir, 'readme.txt'), 'hello')

    // When
    const res = await api('/api/runbooks')
    const body = (await res.json()) as { folder: string; runbooks: Record<string, { title: string }> }

    // Then
    expect(res.status).toBe(200)
    expect(body.folder).toBe(dir)
    expect(Object.keys(body.runbooks).sort()).toEqual([
      'authentication.json',
      'database-migration.json',
      'mobile-app-release.json',
      'react-repo-setup.json',
    ])
    expect(body.runbooks['authentication.json'].title).toBe('Authentication')
  })

  test('Given a folder inside home When listing Then the label writes home as ~', async () => {
    // When
    const body = (await (await api('/api/runbooks')).json()) as { folder: string; label: string }

    // Then
    expect(body.label).toBe('~/runbooks')
    expect(body.folder).toBe(dir)
  })

  test('Given home is the folder itself When listing Then the label is ~', async () => {
    // Given
    const other = await startServer({ dir, appDir, home: dir, port: 0 })

    // When
    const label = await labelFrom(other)

    // Then
    expect(label).toBe('~')
  })

  test('Given a folder outside home When listing Then the label is the full path', async () => {
    // Given
    const other = await startServer({ dir, appDir, home: join(dir, 'elsewhere'), port: 0 })

    // When
    const label = await labelFrom(other)

    // Then
    expect(label).toBe(dir)
  })

  test('Given home is a sibling whose name is a prefix of the folder When listing Then the label is the full path', async () => {
    // Given
    const other = await startServer({ dir, appDir, home: join(dir, '..', 'run'), port: 0 })

    // When
    const label = await labelFrom(other)

    // Then
    expect(label).toBe(dir)
  })

  test('Given a runbook file When reading it Then it returns its content and an empty history', async () => {
    // When
    const res = await api('/api/runbooks/database-migration.json')

    // Then
    expect(res.status).toBe(200)
    const body = (await res.json()) as { runbook: { title: string }; history: unknown[] }
    expect(body.runbook.title).toBe('Database migration')
    expect(body.history).toEqual([])
  })

  test('Given no such file When reading it Then it answers 404', async () => {
    // When
    const res = await api('/api/runbooks/missing.json')

    // Then
    expect(res.status).toBe(404)
  })

  test('Given a changed done list When writing the runbook Then the file on disk holds it', async () => {
    // Given
    const runbook = JSON.parse(readFileSync(join(dir, 'mobile-app-release.json'), 'utf8'))
    runbook.done = ['1.1']

    // When
    const res = await api('/api/runbooks/mobile-app-release.json', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(runbook),
    })

    // Then
    expect(res.status).toBe(204)
    const onDisk = readFileSync(join(dir, 'mobile-app-release.json'), 'utf8')
    expect(JSON.parse(onDisk).done).toEqual(['1.1'])
    expect(onDisk).toBe(JSON.stringify(runbook, null, 2) + '\n')
  })

  test('Given a body that is not a runbook When writing Then it answers 400 and leaves the file alone', async () => {
    // Given
    const before = readFileSync(join(dir, 'mobile-app-release.json'), 'utf8')

    // When
    const res = await api('/api/runbooks/mobile-app-release.json', { method: 'PUT', body: '[1, 2]' })

    // Then
    expect(res.status).toBe(400)
    expect(readFileSync(join(dir, 'mobile-app-release.json'), 'utf8')).toBe(before)
  })

  test('Given a file that does not exist When writing it Then it answers 404', async () => {
    // When
    const res = await api('/api/runbooks/new.json', { method: 'PUT', body: '{"title": "New", "sections": []}' })

    // Then
    expect(res.status).toBe(404)
  })

  test('Given writes to one runbook that overlap When they finish Then every write succeeds', async () => {
    // Given
    const runbook = JSON.parse(readFileSync(join(dir, 'mobile-app-release.json'), 'utf8'))
    const put = (done: string[]) =>
      api('/api/runbooks/mobile-app-release.json', { method: 'PUT', body: JSON.stringify({ ...runbook, done }) })

    // When
    const responses = await Promise.all(Array.from({ length: 20 }, (_, i) => put([`1.${(i % 3) + 1}`])))

    // Then
    expect(responses.map((r) => r.status)).toEqual(Array(20).fill(204))
  })

  test('Given a name that leaves the folder When reading it Then it answers 400', async () => {
    // When
    const res = await api('/api/runbooks/..%2Fsecret.json')

    // Then
    expect(res.status).toBe(400)
  })

  test('Given a name with a malformed escape When reading it Then it answers 400', async () => {
    // When
    const res = await api('/api/runbooks/%E0.json')

    // Then
    expect(res.status).toBe(400)
  })

  test('Given a request for another host name When it arrives Then it answers 403', async () => {
    // When
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(server.url + '/api/runbooks', { headers: { host: 'evil.example:2665' } }, (res) => {
        res.resume()
        resolve(res.statusCode)
      })
      req.on('error', reject)
      req.end()
    })

    // Then
    expect(status).toBe(403)
  })
})

const EVENT = { at: '2026-12-14T09:23:00Z', step: '1.1', event: 'did', note: 'Ran `pnpm install`', session: 's1' }

describe('history', () => {
  test('Given a runbook with a log When reading it Then the history holds every event, skipping lines that do not parse', async () => {
    // Given
    const failed = { ...EVENT, event: 'failed', note: 'Exit 1', out: '1.1-0923-failed.txt' }
    writeFileSync(
      join(dir, 'react-repo-setup.log.jsonl'),
      [JSON.stringify(EVENT), '{"at": "2026-12-14T09:', JSON.stringify(failed)].join('\n') + '\n',
    )

    // When
    const body = (await (await api('/api/runbooks/react-repo-setup.json')).json()) as { history: unknown[] }

    // Then
    expect(body.history).toEqual([EVENT, failed])
  })

  test('Given log lines with a time that is not a time or an out that is not a name When reading Then those events are left out', async () => {
    // Given
    const lines = [{ ...EVENT, at: 'yesterday' }, { ...EVENT, out: 7 }, EVENT]
    writeFileSync(join(dir, 'react-repo-setup.log.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')

    // When
    const body = (await (await api('/api/runbooks/react-repo-setup.json')).json()) as { history: unknown[] }

    // Then
    expect(body.history).toEqual([EVENT])
  })

  test('Given a log and an output folder beside a runbook When listing Then they are not runbooks and the history is keyed by runbook', async () => {
    // Given
    writeFileSync(join(dir, 'react-repo-setup.log.jsonl'), JSON.stringify(EVENT) + '\n')
    mkdirSync(join(dir, 'react-repo-setup.out'))
    writeFileSync(join(dir, 'react-repo-setup.out', '1.1-0923-did.txt'), 'output')

    // When
    const body = (await (await api('/api/runbooks')).json()) as {
      runbooks: Record<string, unknown>
      history: Record<string, unknown[]>
    }

    // Then
    expect(Object.keys(body.runbooks).sort()).toEqual([
      'authentication.json',
      'database-migration.json',
      'mobile-app-release.json',
      'react-repo-setup.json',
    ])
    expect(body.history).toEqual({ 'react-repo-setup.json': [EVENT] })
  })

  test('Given an output file When requesting it Then it is served as plain text', async () => {
    // Given
    mkdirSync(join(dir, 'react-repo-setup.out'))
    writeFileSync(join(dir, 'react-repo-setup.out', '1.1-0923-failed.txt'), 'npm ERR! 404 <script>\n')

    // When
    const res = await api('/api/runbooks/react-repo-setup/out/1.1-0923-failed.txt')

    // Then
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await res.text()).toBe('npm ERR! 404 <script>\n')
  })

  test('Given no such output file When requesting it Then it answers 404', async () => {
    // When
    const res = await api('/api/runbooks/react-repo-setup/out/1.1-0923-failed.txt')

    // Then
    expect(res.status).toBe(404)
  })

  test.each([
    '/api/runbooks/react-repo-setup/out/..%2F..%2Fsecret.txt',
    '/api/runbooks/react-repo-setup/out/..%2Freact-repo-setup.json',
    '/api/runbooks/..%2Fruns/out/1.1-0923-did.txt',
    '/api/runbooks/react-repo-setup/out/.hidden',
    '/api/runbooks/react-repo-setup/out/%E0.txt',
  ])('Given a path that leaves the output folder, %s, When requesting it Then it answers 400', async (path) => {
    // Given
    writeFileSync(join(dir, '..', 'secret.txt'), 'secret')

    // When
    const res = await api(path)

    // Then
    expect(res.status).toBe(400)
  })

  test('Given an output folder for a file that is not a runbook When requesting from it Then it answers 404', async () => {
    // Given
    writeFileSync(join(dir, 'notes.json'), '{"note": "not a runbook"}')
    mkdirSync(join(dir, 'notes.out'))
    writeFileSync(join(dir, 'notes.out', '1.1-0923-did.txt'), 'output')

    // When
    const res = await api('/api/runbooks/notes/out/1.1-0923-did.txt')

    // Then
    expect(res.status).toBe(404)
  })

  test('Given a link in the output folder to a file outside it When requesting the link Then it answers 404', async () => {
    // Given
    writeFileSync(join(dir, '..', 'secret.txt'), 'secret')
    mkdirSync(join(dir, 'react-repo-setup.out'))
    symlinkSync(join(dir, '..', 'secret.txt'), join(dir, 'react-repo-setup.out', '1.1-0923-did.txt'))

    // When
    const res = await api('/api/runbooks/react-repo-setup/out/1.1-0923-did.txt')

    // Then
    expect(res.status).toBe(404)
  })

  test('Given an output folder that is a link to a folder outside When requesting a file from it Then it answers 404', async () => {
    // Given
    const outside = join(dir, '..', 'elsewhere')
    mkdirSync(outside)
    writeFileSync(join(outside, '1.1-0923-did.txt'), 'secret')
    symlinkSync(outside, join(dir, 'react-repo-setup.out'))

    // When
    const res = await api('/api/runbooks/react-repo-setup/out/1.1-0923-did.txt')

    // Then
    expect(res.status).toBe(404)
  })
})

// An open change-event stream; `until` reads it until `text` arrives or three seconds pass, then closes it.
async function openEventStream() {
  const controller = new AbortController()
  const res = await api('/api/events', { signal: controller.signal })
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  await reader.read()
  return {
    async until(text: string): Promise<string> {
      let received = ''
      const deadline = Date.now() + 3000
      while (!received.includes(text) && Date.now() < deadline) {
        const { value } = await Promise.race([
          reader.read(),
          new Promise<{ value: string }>((r) => setTimeout(() => r({ value: '' }), deadline - Date.now())),
        ])
        received += value ?? ''
      }
      controller.abort()
      return received
    },
  }
}

describe('change events', () => {
  test('Given an open event stream When a line is added to a runbook log Then a change event names the runbook', async () => {
    // Given
    const events = await openEventStream()

    // When
    writeFileSync(join(dir, 'react-repo-setup.log.jsonl'), JSON.stringify(EVENT) + '\n')

    // Then
    expect(await events.until('react-repo-setup.json')).toContain('event: change\ndata: {"file":"react-repo-setup.json"}')
  })

  test('Given an open event stream When a runbook is added to the folder Then a change event names it', async () => {
    // Given
    const events = await openEventStream()

    // When
    cpSync(join(FIXTURES, 'database-migration.json'), join(dir, 'new-runbook.json'))

    // Then
    expect(await events.until('new-runbook.json')).toContain('event: change\ndata: {"file":"new-runbook.json"}')
  })
})

describe('app files', () => {
  test('Given a built app When opening the root Then it serves index.html', async () => {
    // When
    const res = await api('/')

    // Then
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    expect(await res.text()).toContain('<title>Runbooks</title>')
  })

  test('Given a built app When requesting an asset Then it serves it with its type', async () => {
    // When
    const res = await api('/assets/app.js')

    // Then
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/javascript')
  })

  test.each(['/react-repo-setup', '/react-repo-setup/2.3', '/no-such-runbook'])(
    'Given a built app When opening the app path %s Then it serves index.html',
    async (path) => {
      // When
      const res = await api(path)

      // Then
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('text/html')
      expect(await res.text()).toContain('<title>Runbooks</title>')
    },
  )

  test('Given a built app When requesting a missing asset Then it answers 404', async () => {
    // When
    const res = await api('/assets/missing.js')

    // Then
    expect(res.status).toBe(404)
  })

  test('Given a built app When requesting a missing API path Then it answers 404', async () => {
    // When
    const res = await api('/api/missing')

    // Then
    expect(res.status).toBe(404)
  })
})

describe('start-up', () => {
  test('Given the port is taken When a second server starts Then it exits 1 naming the port', () => {
    // Given
    const port = new URL(server.url).port

    // When
    const run = spawnSync(process.execPath, [MAIN], {
      env: { ...process.env, RUNBOOKS_DIR: dir, PORT: port },
      encoding: 'utf8',
      timeout: 10000,
    })

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain(`Port ${port} on 127.0.0.1 is already in use`)
  })

  test('Given no RUNBOOKS_DIR When the server starts Then it exits 1 and says what to set', () => {
    // When
    const run = spawnSync(process.execPath, [MAIN], {
      env: { ...process.env, RUNBOOKS_DIR: '' },
      encoding: 'utf8',
      timeout: 10000,
    })

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('RUNBOOKS_DIR')
  })
})
