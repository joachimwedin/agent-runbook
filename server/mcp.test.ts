import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startServer, type RunningServer } from './server.ts'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'runbooks')

let dir: string
let server: RunningServer
let nextId = 1

beforeEach(async () => {
  const root = mkdtempSync(join(tmpdir(), 'runbook-mcp-'))
  dir = join(root, 'runbooks')
  cpSync(FIXTURES, dir, { recursive: true })
  server = await startServer({ dir, appDir: join(root, 'dist'), home: root, port: 0 })
})

afterEach(async () => {
  await server.close()
  rmSync(join(dir, '..'), { recursive: true, force: true })
})

const post = (body: unknown) =>
  fetch(server.url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

async function rpc(method: string, params?: unknown) {
  const res = await post({ jsonrpc: '2.0', id: nextId++, method, params })
  return (await res.json()) as { result?: Record<string, unknown>; error?: { code: number; message: string } }
}

// Calls a tool and returns its text and whether it was refused.
async function call(name: string, args: Record<string, unknown> = {}) {
  const { result } = await rpc('tools/call', { name, arguments: args })
  const content = result!.content as { text: string }[]
  return { text: content[0].text, refused: result!.isError === true }
}

const runbook = (file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as { done: string[] }
const log = (file: string) => {
  const path = join(dir, file.replace(/\.json$/, '.log.jsonl'))
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, string>) : []
}

const LOGGED = { file: 'react-repo-setup.json', step: '2.2', session: 'test-session' }

const NEW_RUNBOOK = {
  title: 'Docs site',
  subtitle: 'docs · a static site from Markdown',
  summary: 'Publish the docs as a static site. You finish with the site live on its own domain.',
  sections: [
    {
      n: 'Build',
      s: 'The site builds locally.',
      y: 'Publishing needs a build that works, so get one before anything else.',
      steps: [
        {
          t: 'Build the site',
          w: 'agent',
          do: 'Run the build in the `docs` folder.',
          c: 'npm run build',
          ex: 'The `dist` folder holds `index.html`.',
          no: 'Run `npm ci` first when a module is missing.',
        },
      ],
    },
  ],
  done: [],
  opened: null,
}

describe('MCP protocol', () => {
  test('Given a client When it initializes Then the server names itself and offers tools in the version asked for', async () => {
    // When
    const { result } = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } })

    // Then
    expect(result).toEqual({
      protocolVersion: '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'agent-runbook', version: '1.0.0' },
    })
  })

  test('Given a notification When it is posted Then the server accepts it with no body', async () => {
    // When
    const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' })

    // Then
    expect(res.status).toBe(202)
    expect(await res.text()).toBe('')
  })

  test('Given a client When it lists tools Then it gets the six runbook tools', async () => {
    // When
    const { result } = await rpc('tools/list')

    // Then
    expect((result!.tools as { name: string }[]).map((t) => t.name)).toEqual([
      'list_runbooks',
      'get_runbook',
      'next_step',
      'log_event',
      'tick_step',
      'create_runbook',
    ])
  })

  test('Given a GET When it reaches /mcp Then the server allows only POST', async () => {
    // When
    const res = await fetch(server.url + '/mcp')

    // Then
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('POST')
  })

  test('Given a body that is not JSON When it is posted Then the server answers a parse error', async () => {
    // When
    const res = await fetch(server.url + '/mcp', { method: 'POST', body: '{' })

    // Then
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32700)
  })

  test('Given an unknown method When it is called Then the server answers method not found', async () => {
    // When
    const { error } = await rpc('resources/list')

    // Then
    expect(error?.code).toBe(-32601)
  })
})

describe('reading runbooks', () => {
  test('Given the fixture folder When listing runbooks Then each shows its progress and next step, nested runbooks counted', async () => {
    // When
    const list = JSON.parse((await call('list_runbooks')).text) as { file: string; done: number; steps: number; next: string }[]

    // Then
    expect(list.find((r) => r.file === 'react-repo-setup.json')).toEqual({
      file: 'react-repo-setup.json',
      title: 'React repo setup',
      done: 3,
      steps: 13,
      next: '2.2 Install dependencies',
    })
  })

  test('Given a runbook When reading it Then it comes with its history', async () => {
    // When
    const body = JSON.parse((await call('get_runbook', { file: 'react-repo-setup.json' })).text) as { runbook: { title: string }; history: unknown[] }

    // Then
    expect(body.runbook.title).toBe('React repo setup')
    expect(Array.isArray(body.history)).toBe(true)
  })

  test('Given a runbook with ticked steps When asking for the next step Then it gets the first unticked one with its section', async () => {
    // When
    const next = JSON.parse((await call('next_step', { file: 'react-repo-setup.json' })).text) as Record<string, unknown>

    // Then
    expect(next.id).toBe('2.2')
    expect(next.section).toBe('Scaffold')
    expect((next.step as { t: string }).t).toBe('Install dependencies')
  })

  test('Given a missing runbook When reading it Then the tool refuses', async () => {
    // When
    const result = await call('get_runbook', { file: 'nope.json' })

    // Then
    expect(result).toEqual({ text: 'No runbook nope.json in the folder', refused: true })
  })
})

describe('recording and ticking', () => {
  test('Given a step When logging an event Then one checked line is appended to its history', async () => {
    // When
    const result = await call('log_event', { ...LOGGED, event: 'did', note: 'Ran `pnpm install`' })

    // Then
    expect(result.refused).toBe(false)
    expect(log('react-repo-setup.json').at(-1)).toMatchObject({ step: '2.2', event: 'did', note: 'Ran `pnpm install`', session: 'test-session' })
  })

  test('Given long output When logging an event Then the output is saved as a file the event names', async () => {
    // When
    await call('log_event', { ...LOGGED, event: 'failed', note: 'Install failed', output: 'ERR_PNPM_FETCH_404\n' })

    // Then
    const event = log('react-repo-setup.json').at(-1)!
    expect(event.out).toMatch(/^2\.2-\d{4}-failed\.txt$/)
    expect(readFileSync(join(dir, 'react-repo-setup.out', event.out), 'utf8')).toBe('ERR_PNPM_FETCH_404\n')
  })

  test('Given a step that does not exist When logging an event Then the tool refuses and writes nothing', async () => {
    // When
    const result = await call('log_event', { ...LOGGED, step: '9.9', event: 'did', note: 'Something' })

    // Then
    expect(result).toEqual({ text: '9.9 did: react-repo-setup.json has no step 9.9', refused: true })
    expect(log('react-repo-setup.json').some((e) => e.step === '9.9')).toBe(false)
  })

  test('Given an unknown event When logging it Then the tool refuses with the allowed events', async () => {
    // When
    const result = await call('log_event', { ...LOGGED, event: 'finished', note: 'Done' })

    // Then
    expect(result.refused).toBe(true)
    expect(result.text).toContain('did, failed, recovered, checked, note')
  })

  test('Given a step whose latest event is not checked When ticking it Then the tool refuses and the runbook is unchanged', async () => {
    // Given
    await call('log_event', { ...LOGGED, event: 'did', note: 'Ran `pnpm install`' })

    // When
    const result = await call('tick_step', { file: 'react-repo-setup.json', step: '2.2' })

    // Then
    expect(result.refused).toBe(true)
    expect(result.text).toContain('record "checked"')
    expect(runbook('react-repo-setup.json').done).not.toContain('2.2')
  })

  test('Given a checked step When ticking it Then it is added to done and the next step moves on', async () => {
    // Given
    await call('log_event', { ...LOGGED, event: 'checked', note: '`pnpm-lock.yaml` exists' })

    // When
    const result = await call('tick_step', { file: 'react-repo-setup.json', step: '2.2' })

    // Then
    expect(result).toEqual({ text: '2.2 Install dependencies is ticked.', refused: false })
    expect(runbook('react-repo-setup.json').done).toEqual(['1.1', '1.2', '2.1', '2.2'])
    expect(JSON.parse((await call('next_step', { file: 'react-repo-setup.json' })).text).id).toBe('2.3')
  })

  test('Given a runbook step When ticking it Then the tool refuses, since the nested runbook decides', async () => {
    // When
    const result = await call('tick_step', { file: 'react-repo-setup.json', step: '4.2' })

    // Then
    expect(result).toEqual({ text: '4.2 is a runbook step: it ticks itself when authentication.json is finished', refused: true })
  })
})

describe('creating runbooks', () => {
  test('Given a runbook that follows the rules When creating it Then it is saved in the folder', async () => {
    // When
    const result = await call('create_runbook', { file: 'docs-site.json', runbook: NEW_RUNBOOK })

    // Then
    expect(result).toEqual({ text: 'Saved docs-site.json.', refused: false })
    expect(runbook('docs-site.json')).toEqual(NEW_RUNBOOK)
  })

  test('Given a runbook with problems When creating it Then the tool lists them and saves nothing', async () => {
    // Given
    const broken = { ...NEW_RUNBOOK, sections: [{ ...NEW_RUNBOOK.sections[0], steps: [{ ...NEW_RUNBOOK.sections[0].steps[0], w: 'bot' }] }] }

    // When
    const result = await call('create_runbook', { file: 'docs-site.json', runbook: broken })

    // Then
    expect(result.refused).toBe(true)
    expect(result.text).toContain('docs-site.json: step 1.1 w: must be "agent", "human" or "runbook", not "bot"')
    expect(readdirSync(dir)).not.toContain('docs-site.json')
  })

  test('Given a file name that exists When creating a runbook Then the tool refuses and the file is unchanged', async () => {
    // Given
    const before = readFileSync(join(dir, 'authentication.json'), 'utf8')

    // When
    const result = await call('create_runbook', { file: 'authentication.json', runbook: NEW_RUNBOOK })

    // Then
    expect(result).toEqual({ text: 'authentication.json already exists; choose another name', refused: true })
    expect(readFileSync(join(dir, 'authentication.json'), 'utf8')).toBe(before)
  })
})
