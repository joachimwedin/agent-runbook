import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { checkHistory, outName } from './history.ts'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'runbooks')

function samples(): Record<string, unknown> {
  return Object.fromEntries(
    readdirSync(FIXTURES).map((f) => [f, JSON.parse(readFileSync(join(FIXTURES, f), 'utf8'))]),
  )
}

const line = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({ at: '2026-12-14T09:23:00Z', step: '1.1', event: 'did', note: 'Ran `pnpm install`', session: 's1', ...fields })

const log = (...lines: string[]) => lines.join('\n') + '\n'

describe('accepts', () => {
  test('Given a log whose lines name existing steps and output files When checked Then it has no problems', () => {
    // Given
    const logs = {
      'react-repo-setup.log.jsonl': log(
        line({ event: 'failed', note: 'Exit 1', out: '1.1-0923-failed.txt' }),
        line({ event: 'recovered', note: 'Retried; exit 0' }),
        line({ step: '4.3', event: 'checked', note: 'HTTP 200 from the live URL' }),
      ),
    }
    const outs = { 'react-repo-setup.out': ['1.1-0923-failed.txt'] }

    // When
    const problems = checkHistory(samples(), logs, outs)

    // Then
    expect(problems).toEqual([])
  })

  test('Given a folder without logs When checked Then it has no problems', () => {
    // When
    const problems = checkHistory(samples(), {}, {})

    // Then
    expect(problems).toEqual([])
  })
})

describe('rejects', () => {
  test('Given a line that is not JSON When checked Then it names the file and the line', () => {
    // Given
    const logs = { 'react-repo-setup.log.jsonl': log(line(), '{"at": "2026-12-14T09:') }

    // When
    const problems = checkHistory(samples(), logs, {})

    // Then
    expect(problems).toEqual(['react-repo-setup.log.jsonl line 2: not JSON'])
  })

  test('Given a blank line between events When checked Then it is a problem', () => {
    // Given
    const logs = { 'react-repo-setup.log.jsonl': log(line(), '', line()) }

    // When
    const problems = checkHistory(samples(), logs, {})

    // Then
    expect(problems).toEqual(['react-repo-setup.log.jsonl line 2: empty; write one event per line'])
  })

  test('Given a line naming a step the runbook does not have When checked Then it says so', () => {
    // Given
    const logs = { 'react-repo-setup.log.jsonl': log(line({ step: '9.1' })) }

    // When
    const problems = checkHistory(samples(), logs, {})

    // Then
    expect(problems).toEqual(['react-repo-setup.log.jsonl line 1: react-repo-setup.json has no step 9.1'])
  })

  test('Given a line whose output file is missing When checked Then it names the missing file', () => {
    // Given
    const logs = { 'react-repo-setup.log.jsonl': log(line({ event: 'failed', out: '1.1-0923-failed.txt' })) }
    const outs = { 'react-repo-setup.out': ['1.1-0923-did.txt'] }

    // When
    const problems = checkHistory(samples(), logs, outs)

    // Then
    expect(problems).toEqual([
      'react-repo-setup.log.jsonl line 1: out file react-repo-setup.out/1.1-0923-failed.txt does not exist',
    ])
  })

  test('Given an output file named and no output folder When checked Then it names the missing file', () => {
    // Given
    const logs = { 'react-repo-setup.log.jsonl': log(line({ out: '1.1-0923-did.txt' })) }

    // When
    const problems = checkHistory(samples(), logs, {})

    // Then
    expect(problems).toEqual([
      'react-repo-setup.log.jsonl line 1: out file react-repo-setup.out/1.1-0923-did.txt does not exist',
    ])
  })

  test('Given a log without its runbook When checked Then it is a problem', () => {
    // Given
    const logs = { 'gone.log.jsonl': log(line()) }

    // When
    const problems = checkHistory(samples(), logs, {})

    // Then
    expect(problems).toEqual(['gone.log.jsonl: no runbook gone.json beside it'])
  })

  test('Given an output folder without its runbook When checked Then it is a problem', () => {
    // Given
    const outs = { 'gone.out': ['1.1-0923-did.txt'] }

    // When
    const problems = checkHistory(samples(), {}, outs)

    // Then
    expect(problems).toEqual(['gone.out: no runbook gone.json beside it'])
  })

  test.each([
    [{ event: 'ticked' }, 'event: must be one of did, failed, recovered, checked, note'],
    [{ note: ' ' }, 'note: must be non-empty text'],
    [{ session: undefined }, 'session: missing'],
    [{ at: '14 Dec 09:23' }, 'at: must be an ISO time with its time zone, e.g. 2026-12-14T09:23:00Z'],
    [{ step: 'two' }, 'step: must be a step id such as 2.3'],
    [{ out: '../secret.txt' }, 'out: must be a file name like 2.3-0923-failed.txt'],
    [{ by: 'agent' }, 'unknown keys: by'],
  ])('Given a line with %j When checked Then it says %s', (fields, message) => {
    // Given
    const logs = { 'react-repo-setup.log.jsonl': log(line(fields)) }

    // When
    const problems = checkHistory(samples(), logs, {})

    // Then
    expect(problems).toEqual([`react-repo-setup.log.jsonl line 1: ${message}`])
  })

  test('Given a line that is a list When checked Then it must be an object', () => {
    // Given
    const logs = { 'react-repo-setup.log.jsonl': log('[1, 2]') }

    // When
    const problems = checkHistory(samples(), logs, {})

    // Then
    expect(problems).toEqual(['react-repo-setup.log.jsonl line 1: must be one object with at, step, event, note and session'])
  })
})

describe('command line', () => {
  const CLI = join(import.meta.dirname, 'cli.ts')

  function folderWithHistory() {
    const dir = join(mkdtempSync(join(tmpdir(), 'runbook-history-')), 'runbooks')
    cpSync(FIXTURES, dir, { recursive: true })
    mkdirSync(join(dir, 'react-repo-setup.out'))
    writeFileSync(join(dir, 'react-repo-setup.out', '1.1-0923-failed.txt'), 'npm ERR! 404\n')
    return dir
  }

  test('Given a folder with a valid log and its output folder When validating Then it prints ok', () => {
    // Given
    const dir = folderWithHistory()
    writeFileSync(join(dir, 'react-repo-setup.log.jsonl'), log(line({ event: 'failed', out: '1.1-0923-failed.txt' })))

    // When
    const run = spawnSync(process.execPath, [CLI, dir], { encoding: 'utf8' })

    // Then
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
    expect(run.stdout).toContain('ok: 4 runbooks')
  })

  test('Given a folder with a log naming a missing step and a missing output file When validating Then it fails naming both', () => {
    // Given
    const dir = folderWithHistory()
    writeFileSync(
      join(dir, 'react-repo-setup.log.jsonl'),
      log(line({ step: '7.7' }), line({ out: '1.1-0923-did.txt' })),
    )

    // When
    const run = spawnSync(process.execPath, [CLI, dir], { encoding: 'utf8' })

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('react-repo-setup.log.jsonl line 1: react-repo-setup.json has no step 7.7')
    expect(run.stderr).toContain(
      'react-repo-setup.log.jsonl line 2: out file react-repo-setup.out/1.1-0923-did.txt does not exist',
    )
  })

  test('Given a log and an output folder left behind by a removed runbook When validating Then it fails naming both', () => {
    // Given
    const dir = folderWithHistory()
    writeFileSync(join(dir, 'old.log.jsonl'), log(line()))
    mkdirSync(join(dir, 'old.out'))

    // When
    const run = spawnSync(process.execPath, [CLI, dir], { encoding: 'utf8' })

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('old.log.jsonl: no runbook old.json beside it')
    expect(run.stderr).toContain('old.out: no runbook old.json beside it')
  })

  test('Given a runbook that is not JSON with a log and an output folder When validating Then only the runbook is reported', () => {
    // Given
    const dir = folderWithHistory()
    writeFileSync(join(dir, 'react-repo-setup.json'), '{"title": ')
    writeFileSync(join(dir, 'react-repo-setup.log.jsonl'), log(line()))

    // When
    const run = spawnSync(process.execPath, [CLI, dir], { encoding: 'utf8' })

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('react-repo-setup.json: ')
    expect(run.stderr).not.toContain('react-repo-setup.log.jsonl')
    expect(run.stderr).not.toContain('react-repo-setup.out')
  })
})

describe('output file names', () => {
  test('Given a free name When naming an output Then it is the step, the UTC hour and minute, and the event', () => {
    // When
    const name = outName('2.3', 'failed', new Date('2026-12-14T09:05:30Z'), [])

    // Then
    expect(name).toBe('2.3-0905-failed.txt')
  })

  test('Given that name and its -2 are taken When naming an output Then it adds -3', () => {
    // When
    const name = outName('2.3', 'failed', new Date('2026-12-14T09:05:30Z'), ['2.3-0905-failed.txt', '2.3-0905-failed-2.txt'])

    // Then
    expect(name).toBe('2.3-0905-failed-3.txt')
  })
})
