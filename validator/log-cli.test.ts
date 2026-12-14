import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'runbooks')
const LOG_CLI = join(import.meta.dirname, 'log-cli.ts')
const VALIDATE_CLI = join(import.meta.dirname, 'cli.ts')

function folder(): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'runbook-log-')), 'runbooks')
  cpSync(FIXTURES, dir, { recursive: true })
  return dir
}

function log(args: string[], input = '', session: string | undefined = 'session-1') {
  return spawnSync(process.execPath, [LOG_CLI, ...args], {
    encoding: 'utf8',
    input,
    env: { ...process.env, CLAUDE_CODE_SESSION_ID: session },
  })
}

const linesOf = (dir: string) =>
  readFileSync(join(dir, 'react-repo-setup.log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

describe('appends', () => {
  test('Given a runbook When logging an event Then one line with the time, step, event, note and session is added', () => {
    // Given
    const dir = folder()

    // When
    const run = log([join(dir, 'react-repo-setup.json'), '1.1', 'did', 'Ran `pnpm install`'])

    // Then
    expect(run.status).toBe(0)
    const [line] = linesOf(dir)
    expect(line).toMatchObject({ step: '1.1', event: 'did', note: 'Ran `pnpm install`', session: 'session-1' })
    expect(Date.now() - Date.parse(line.at)).toBeLessThan(60_000)
  })

  test('Given a log with a line When logging another event Then the first line stays and the new one follows', () => {
    // Given
    const dir = folder()
    log([join(dir, 'react-repo-setup.json'), '1.1', 'did', 'First'])

    // When
    log([join(dir, 'react-repo-setup.json'), '1.1', 'checked', 'Second'])

    // Then
    expect(linesOf(dir).map((l) => l.note)).toEqual(['First', 'Second'])
  })

  test('Given output on stdin When logging with --out Then the output goes to a file the line names, and the folder validates', () => {
    // Given
    const dir = folder()

    // When
    const run = log([join(dir, 'react-repo-setup.json'), '1.1', 'failed', 'Exit 1', '--out'], 'npm ERR! 404\n')

    // Then
    expect(run.status).toBe(0)
    const [line] = linesOf(dir)
    expect(line.out).toMatch(/^1\.1-\d{4}-failed\.txt$/)
    expect(readFileSync(join(dir, 'react-repo-setup.out', line.out), 'utf8')).toBe('npm ERR! 404\n')
    expect(spawnSync(process.execPath, [VALIDATE_CLI, dir], { encoding: 'utf8' }).status).toBe(0)
  })
})

describe('rejects', () => {
  test.each([
    [['9.9', 'did', 'Ran it'], 'react-repo-setup.json has no step 9.9'],
    [['1.1', 'ticked', 'Ticked'], 'event: must be one of did, failed, recovered, checked, note'],
    [['1.1', 'did', ' '], 'note: must be non-empty text'],
  ])('Given the arguments %j When logging Then it exits 1 saying %s and writes nothing', (args, message) => {
    // Given
    const dir = folder()

    // When
    const run = log([join(dir, 'react-repo-setup.json'), ...args])

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain(message)
    expect(existsSync(join(dir, 'react-repo-setup.log.jsonl'))).toBe(false)
  })

  test('Given no session id When logging Then it exits 2 and asks for one', () => {
    // Given
    const dir = folder()

    // When
    const run = log([join(dir, 'react-repo-setup.json'), '1.1', 'did', 'Ran it'], '', '')

    // Then
    expect(run.status).toBe(2)
    expect(run.stderr).toContain('--session')
  })

  test('Given a file that is not a runbook When logging Then it exits 1 and writes nothing', () => {
    // Given
    const dir = folder()
    writeFileSync(join(dir, 'notes.json'), '{"note": 1}')

    // When
    const run = log([join(dir, 'notes.json'), '1.1', 'did', 'Ran it'])

    // Then
    expect(run.status).toBe(1)
    expect(existsSync(join(dir, 'notes.log.jsonl'))).toBe(false)
  })

  test('Given --out and empty stdin When logging Then it exits 1 and writes nothing', () => {
    // Given
    const dir = folder()

    // When
    const run = log([join(dir, 'react-repo-setup.json'), '1.1', 'did', 'Ran it', '--out'], '')

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('stdin')
    expect(existsSync(join(dir, 'react-repo-setup.log.jsonl'))).toBe(false)
  })
})
