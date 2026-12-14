import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { checkRunbooks } from './validate.ts'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'runbooks')

type Book = Record<string, any>

function samples(): Record<string, Book> {
  return Object.fromEntries(
    readdirSync(FIXTURES).map((f) => [f, JSON.parse(readFileSync(join(FIXTURES, f), 'utf8'))]),
  )
}

function withStep(fields: Book): Record<string, Book> {
  const books = samples()
  Object.assign(books['react-repo-setup.json'].sections[0].steps[0], fields)
  return books
}

describe('accepts', () => {
  test('Given the fixture folder When checked Then it has no problems and only warns about the long Ship summary', () => {
    // Given
    const books = samples()

    // When
    const result = checkRunbooks(books)

    // Then
    expect(result.problems).toEqual([])
    expect(result.warnings).toEqual([
      'react-repo-setup.json: section 4 (Ship) s: the summary is 57 characters; aim for under 50',
    ])
  })

  test('Given a placeholder in angle brackets When checked Then it is not taken for HTML', () => {
    // Given
    const books = withStep({ c: 'gh repo create <repo-name>' })

    // When
    const result = checkRunbooks(books)

    // Then
    expect(result.problems).toEqual([])
  })

  test('Given bold text When checked Then it has no problems', () => {
    // Given
    const books = withStep({ do: 'Run it **twice**.' })

    // When
    const result = checkRunbooks(books)

    // Then
    expect(result.problems).toEqual([])
  })

  test('Given an https link in Do and a URL inside backticks When checked Then it has no problems or warnings', () => {
    // Given
    const books = withStep({ do: 'Create the repo on [GitHub](https://github.com/new); the API is at `https://api.github.com`.' })

    // When
    const result = checkRunbooks(books)

    // Then
    expect(result.problems).toEqual([])
    expect(result.warnings.filter((w) => w.includes('step 1.1'))).toEqual([])
  })

  test('Given links to another runbook and to one of its steps When checked Then it has no problems', () => {
    // Given
    const books = withStep({
      do: 'Set up [sign-in](authentication) first.',
      no: 'Go back to [the migration](database-migration/1.2).',
    })

    // When
    const result = checkRunbooks(books)

    // Then
    expect(result.problems).toEqual([])
  })

  test('Given a command list When checked Then it has no problems', () => {
    // Given
    const books = withStep({ c: ['cd app', 'pnpm install'] })

    // When
    const result = checkRunbooks(books)

    // Then
    expect(result.problems).toEqual([])
  })
})

describe('rejects', () => {
  const problemsOf = (books: Record<string, unknown>) => checkRunbooks(books).problems

  test('Given an unknown role When checked Then it is rejected', () => {
    // Given
    const books = withStep({ w: 'bot' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1 w: must be "agent", "human" or "runbook", not "bot"')
  })

  test('Given a missing Expect When checked Then it is rejected', () => {
    // Given
    const books = samples()
    delete books['react-repo-setup.json'].sections[0].steps[0].ex

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1 ex: must be a non-empty string')
  })

  test('Given a blank title When checked Then it is rejected', () => {
    // Given
    const books = withStep({ t: '  ' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1 t: must be a non-empty string')
  })

  test('Given a missing summary When checked Then it is rejected', () => {
    // Given
    const books = samples()
    delete books['database-migration.json'].summary

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('database-migration.json: summary: must be a non-empty string')
  })

  test('Given a file that is not an object When checked Then it is rejected', () => {
    // Given
    const books: Record<string, unknown> = { ...samples(), 'list.json': [1, 2] }

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'list.json: the file must hold one object with title, summary, sections, done and opened',
    )
  })

  test('Given no sections When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['database-migration.json'].sections = []

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('database-migration.json: sections: must be a non-empty list')
  })

  test('Given a missing opened When checked Then it is rejected', () => {
    // Given
    const books = samples()
    delete books['database-migration.json'].opened

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('database-migration.json: opened: missing; start with null')
  })

  test('Given a numbered step title When checked Then it is rejected', () => {
    // Given
    const books = withStep({ t: '2.3 Add CI' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1: the title starts with a number; ids are generated')
  })

  test('Given a numbered section name When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['database-migration.json'].sections[0].n = '1. Replicate'

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'database-migration.json: section 1 (1. Replicate): the name starts with a number; numbers are generated',
    )
  })

  test('Given HTML in text When checked Then it is rejected', () => {
    // Given
    const books = withStep({ do: 'Run <b>this</b>.' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: step 1.1 do: contains HTML; use backticks for code and plain text otherwise',
    )
  })

  test('Given two commands in one string When checked Then it is rejected', () => {
    // Given
    const books = withStep({ c: 'cd app\npnpm install' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1 c: one command per entry; split the lines into a list')
  })

  test('Given an empty command list When checked Then it is rejected', () => {
    // Given
    const books = withStep({ c: [] })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1 c: an empty list; leave c out when nothing runs')
  })

  test('Given a blank command When checked Then it is rejected', () => {
    // Given
    const books = withStep({ c: ['ls', ' '] })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1 c: every command must be a non-empty string')
  })

  test('Given nine steps in a section When checked Then it is rejected', () => {
    // Given
    const books = samples()
    const section = books['react-repo-setup.json'].sections[0]
    section.steps = Array.from({ length: 9 }, () => structuredClone(section.steps[0]))

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: section 1 (Prerequisites): 9 steps; split it into sections of at most 8',
    )
  })

  test('Given a section without steps When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['database-migration.json'].sections[1].steps = []

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('database-migration.json: section 2 (Switch): steps must be a non-empty list')
  })

  test('Given a section without a reason When checked Then it is rejected', () => {
    // Given
    const books = samples()
    delete books['react-repo-setup.json'].sections[1].y

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: section 2 (Scaffold) y: must be a non-empty string')
  })

  test('Given a section with an empty reason When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['react-repo-setup.json'].sections[1].y = ''

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: section 2 (Scaffold) y: must be a non-empty string')
  })

  test('Given a link to a runbook that is not in the folder in a reason When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['react-repo-setup.json'].sections[1].y = 'Sign-in from [auth](missing) needs a running app.'

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: section 2 (Scaffold) y: the link to missing names no runbook in the folder (missing.json)',
    )
  })

  test('Given backticks in a section summary When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['react-repo-setup.json'].sections[0].s = 'Tools in `PATH`.'

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: section 1 (Prerequisites) s: backticks show as-is in the index; write plain text',
    )
  })

  test('Given a mailto link in Expect When checked Then it is rejected', () => {
    // Given
    const books = withStep({ ex: 'A reply from [support](mailto:help@example.com).' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: step 1.1 ex: the link to mailto:help@example.com is neither http(s) nor a runbook; it shows as plain text',
    )
  })

  test('Given a link to a runbook that is not in the folder When checked Then it is rejected', () => {
    // Given
    const books = withStep({ do: 'Follow [billing](billing-setup).' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: step 1.1 do: the link to billing-setup names no runbook in the folder (billing-setup.json)',
    )
  })

  test('Given a link to a runbook by its file name When checked Then it is rejected', () => {
    // Given
    const books = withStep({ do: 'Follow [sign-in](authentication.json).' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: step 1.1 do: the link to authentication.json names no runbook in the folder (authentication.json.json)',
    )
  })

  test('Given a link to a step that the runbook does not have When checked Then it is rejected', () => {
    // Given
    const books = withStep({ ex: 'As in [the migration](database-migration/9.9).' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: step 1.1 ex: the link to database-migration/9.9 names no step 9.9 in database-migration.json',
    )
  })

  test('Given a relative link with more than one slash When checked Then it is rejected', () => {
    // Given
    const books = withStep({ no: 'See [the notes](docs/notes/setup).' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: step 1.1 no: the link to docs/notes/setup is neither http(s) nor a runbook; it shows as plain text',
    )
  })

  test('Given a link in a step title When checked Then it is rejected', () => {
    // Given
    const books = withStep({ t: 'Open [GitHub](https://github.com/new)' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1 t: links show as-is here; write plain text')
  })

  test('Given a link in a section name and summary When checked Then both are rejected', () => {
    // Given
    const books = samples()
    Object.assign(books['react-repo-setup.json'].sections[0], {
      n: '[Tools](https://nodejs.org)',
      s: 'Node from [nodejs.org](https://nodejs.org).',
    })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toEqual(
      expect.arrayContaining([
        'react-repo-setup.json: section 1 ([Tools](https://nodejs.org)) n: links show as-is here; write plain text',
        'react-repo-setup.json: section 1 ([Tools](https://nodejs.org)) s: links show as-is here; write plain text',
      ]),
    )
  })

  test('Given an unknown step key When checked Then it is rejected', () => {
    // Given
    const books = withStep({ id: '1.1' })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 1.1: unknown keys for agent steps: id')
  })

  test('Given an unknown top-level key When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['database-migration.json'].owner = 'me'

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('database-migration.json: unknown keys: owner')
  })

  test('Given commands on a runbook step When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['react-repo-setup.json'].sections[3].steps[1].c = 'ls'

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 4.2: unknown keys for runbook steps: c')
  })

  test('Given a runbook step whose file is missing When checked Then it is rejected', () => {
    // Given
    const books = samples()
    delete books['authentication.json']

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('react-repo-setup.json: step 4.2 rb: authentication.json is not in the folder')
  })

  test('Given two parents for one runbook When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['mobile-app-release.json'].sections[0].steps.push({
      t: 'Set up authentication',
      w: 'runbook',
      do: 'Add sign-in.',
      rb: 'authentication.json',
    })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'authentication.json: has two parents (mobile-app-release.json and react-repo-setup.json); a runbook has at most one',
    )
  })

  test('Given a runbook inside itself When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['authentication.json'].sections[0].steps.push({
      t: 'Back to the start',
      w: 'runbook',
      do: 'Loop.',
      rb: 'react-repo-setup.json',
    })

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'authentication.json: is inside itself through authentication.json; nesting must not loop',
    )
  })

  test('Given a runbook step in done When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['react-repo-setup.json'].done.push('4.2')

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain(
      'react-repo-setup.json: done: 4.2 is a runbook step; its state comes from the nested runbook',
    )
  })

  test('Given a done id that is not a step When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['database-migration.json'].done = ['9.9']

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('database-migration.json: done: 9.9 is not a step')
  })

  test('Given an opened value that is not a date When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['database-migration.json'].opened = 'yesterday'

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('database-migration.json: opened: must be null or an ISO date')
  })

  test('Given a subtitle on a nested runbook When checked Then it is rejected', () => {
    // Given
    const books = samples()
    books['authentication.json'].subtitle = 'Acme web'

    // When
    const problems = problemsOf(books)

    // Then
    expect(problems).toContain('authentication.json: subtitle must be empty in a nested runbook')
  })
})

describe('warns', () => {
  const warningsOf = (books: Record<string, unknown>) => checkRunbooks(books).warnings

  test('Given a vague Expect When checked Then it warns', () => {
    // Given
    const books = withStep({ ex: 'It works.' })

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings).toContain('react-repo-setup.json: step 1.1 ex: says "it works"; name something observable')
  })

  test('Given an If not that only says try again When checked Then it warns', () => {
    // Given
    const books = withStep({ no: 'Try again.' })

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings).toContain(
      'react-repo-setup.json: step 1.1 no: only says "try again"; name the likely failure and its fix',
    )
  })

  test('Given a reason that repeats the section summary When checked Then it warns', () => {
    // Given
    const books = samples()
    books['react-repo-setup.json'].sections[1].y = 'Get a Vite and React app running locally.'

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings).toContain(
      'react-repo-setup.json: section 2 (Scaffold) y: repeats the summary; say why the section exists and why it comes here',
    )
  })

  test('Given a reason that shares a word or two with the summary When checked Then it does not warn', () => {
    // Given
    const books = samples()
    books['react-repo-setup.json'].sections[1].y =
      'Every later section builds on a running app, so get one working before adding tooling.'

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings.filter((w) => w.includes('section 2 (Scaffold) y'))).toEqual([])
  })

  test('Given a long step title When checked Then it warns', () => {
    // Given
    const books = withStep({ t: 'Check that Node, pnpm and Corepack are all installed now' })

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings).toContain('react-repo-setup.json: step 1.1: the title is 56 characters; aim for under 50')
  })

  test('Given a section name of four words When checked Then it warns', () => {
    // Given
    const books = samples()
    books['database-migration.json'].sections[0].n = 'Replicate the main database'

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings).toContain(
      'database-migration.json: section 1 (Replicate the main database): the name has more than 3 words',
    )
  })

  test('Given an odd number of backticks When checked Then it warns', () => {
    // Given
    const books = withStep({ do: 'Run `pnpm -v.' })

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings).toContain(
      'react-repo-setup.json: step 1.1 do: an odd number of backticks; one will show as a stray `',
    )
  })

  test('Given a bare URL in If not When checked Then it warns to write it as a link', () => {
    // Given
    const books = withStep({ no: 'Ask support at https://support.anthropic.com.' })

    // When
    const warnings = warningsOf(books)

    // Then
    expect(warnings).toContain('react-repo-setup.json: step 1.1 no: a bare URL; write it as [text](url)')
  })

  test('Given a file name that is not kebab case When checked Then it warns and has no problems', () => {
    // Given
    const books = samples()
    books['Database_Migration.json'] = books['database-migration.json']
    delete books['database-migration.json']

    // When
    const result = checkRunbooks(books)

    // Then
    expect(result.problems).toEqual([])
    expect(result.warnings).toContain(
      'Database_Migration.json: name the file after the title in kebab case, e.g. react-repo-setup.json',
    )
  })
})

describe('command line', () => {
  test('Given the fixture folder When the CLI runs Then it prints the ok line', () => {
    // When
    const out = execFileSync(process.execPath, [join(import.meta.dirname, 'cli.ts'), FIXTURES], {
      encoding: 'utf8',
    })

    // Then
    expect(out).toContain('ok: 4 runbooks')
  })

  test('Given a folder without JSON files When the CLI runs Then it exits 1 and says so', () => {
    // Given
    const empty = mkdtempSync(join(tmpdir(), 'runbooks-empty-'))

    // When
    const run = spawnSync(process.execPath, [join(import.meta.dirname, 'cli.ts'), empty], { encoding: 'utf8' })

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toBe(`${empty}: no .json files\n`)
  })

  test('Given a folder with a broken file When the CLI runs Then it exits 1 and names the file', () => {
    // When
    let failure: { status: number; stderr: string } | undefined
    try {
      execFileSync(process.execPath, [join(import.meta.dirname, 'cli.ts'), join(import.meta.dirname, 'testdata')], {
        encoding: 'utf8',
        stdio: 'pipe',
      })
    } catch (e) {
      failure = e as { status: number; stderr: string }
    }

    // Then
    expect(failure?.status).toBe(1)
    expect(failure?.stderr).toContain('broken.json: ')
  })
})
