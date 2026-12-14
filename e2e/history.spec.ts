import { expect, test, type Page } from '@playwright/test'
import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Times are stored in UTC and shown in the browser's zone: a fixed zone makes them read the same on any machine.
test.use({ timezoneId: 'UTC' })

let folder: string

const work = (t: string, w = 'agent') => ({ t, w, do: 'Do it.', ex: 'It is done.', no: 'Try again.' })

const RUNBOOK = {
  title: 'History',
  summary: 'A runbook with a history, written by the test.',
  sections: [{ n: 'Build', s: 'A built app.', y: 'The test needs a section.', steps: [work('Build the app'), work('Ship it')] }],
  done: [],
  opened: null,
}

interface Event {
  at: string
  step: string
  event: string
  note: string
  out?: string
}

const at = (time: string, day = '14') => `2026-12-${day}T${time}:00Z`
const event = (time: string, kind: string, note: string, extra: Partial<Event> = {}): Event => ({
  at: at(time),
  step: '1.1',
  event: kind,
  note,
  ...extra,
})

const line = (e: Event) => JSON.stringify({ session: 'test-session', ...e }) + '\n'

function useHistory(events: Event[], outputs: Record<string, string> = {}) {
  for (const file of readdirSync(folder)) rmSync(join(folder, file), { recursive: true, force: true })
  writeFileSync(join(folder, 'history.json'), JSON.stringify(RUNBOOK))
  if (Object.keys(outputs).length) mkdirSync(join(folder, 'history.out'))
  for (const [file, text] of Object.entries(outputs)) writeFileSync(join(folder, 'history.out', file), text)
  writeFileSync(join(folder, 'history.log.jsonl'), events.map(line).join(''))
}

async function openStep(page: Page, id = '1.1') {
  await page.goto('/history')
  await page.locator(`#c${id.replace('.', '\\.')} .ttl`).click()
  return page.locator(`#c${id.replace('.', '\\.')}`)
}

const FIVE = [
  event('09:20', 'did', 'Ran `pnpm build`'),
  event('09:21', 'failed', 'Exit 1: missing `tsconfig.json`'),
  event('09:22', 'recovered', 'Restored `tsconfig.json` from git'),
  event('09:23', 'did', 'Ran `pnpm build` again'),
  event('09:24', 'checked', '`dist/index.html` exists, 3 assets'),
]

test.beforeEach(async ({ request }) => {
  folder = ((await (await request.get('/api/runbooks')).json()) as { folder: string }).folder
})

test('Given a step with five events When opening it Then History shows the last three under a link counting the two earlier ones and the failed one', async ({
  page,
}) => {
  // Given
  useHistory(FIVE)

  // When
  const card = await openStep(page)

  // Then
  await expect(card.locator('.sx.hi h4')).toHaveText('History')
  await expect(card.locator('.hl .more')).toHaveText('2 earlier events, 1 failed')
  await expect(card.locator('.hl li:visible:not(.more)')).toHaveText([
    '09:22Restored tsconfig.json from git',
    '09:23Ran pnpm build again',
    '09:24dist/index.html exists, 3 assets',
  ])
})

test('Given a folded history When clicking the earlier events link Then every event shows in order, the link goes and only the failed line is soft red', async ({
  page,
}) => {
  // Given
  useHistory(FIVE)
  const card = await openStep(page)

  // When
  await card.locator('.hl .more button').click()

  // Then
  await expect(card.locator('.hl .more')).toHaveCount(0)
  const lines = card.locator('.hl li')
  await expect(lines).toHaveCount(5)
  await expect(lines.nth(1)).toHaveText('09:21Exit 1: missing tsconfig.json')
  await expect(lines.nth(1).locator('.n')).toHaveCSS('color', 'rgb(240, 160, 160)')
  await expect(lines.nth(0).locator('.n')).toHaveCSS('color', 'rgb(139, 145, 157)')
  await expect(lines.nth(2).locator('.n')).toHaveCSS('color', 'rgb(139, 145, 157)')
})

test('Given earlier events without a failure When opening the step Then the link only counts them', async ({ page }) => {
  // Given
  useHistory([event('09:20', 'did', 'One'), ...FIVE.slice(2)])

  // When
  const card = await openStep(page)

  // Then
  await expect(card.locator('.hl .more')).toHaveText('1 earlier event')
})

test('Given three events When opening the step Then all show with no earlier events link', async ({ page }) => {
  // Given
  useHistory(FIVE.slice(2))

  // When
  const card = await openStep(page)

  // Then
  await expect(card.locator('.hl li')).toHaveCount(3)
  await expect(card.locator('.hl .more')).toHaveCount(0)
})

test('Given a step without events When opening it Then it has no History section', async ({ page }) => {
  // Given
  useHistory(FIVE)

  // When
  const card = await openStep(page, '1.2')

  // Then
  await expect(card.locator('.sx.no')).toBeVisible()
  await expect(card.locator('.sx.hi')).toHaveCount(0)
})

test('Given an event with output When clicking its output link Then a scrolling box of about 12 lines shows the file, with a copy button', async ({
  page,
}) => {
  // Given
  const output = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n')
  useHistory([event('09:21', 'failed', 'Exit 1', { out: '1.1-0921-failed.txt' })], { '1.1-0921-failed.txt': output })
  const card = await openStep(page)

  // When
  await card.locator('.hl .o').click()

  // Then
  const box = card.locator('.hl .ob')
  await expect(box.locator('pre')).toHaveText(output)
  await expect(box.locator('.cp')).toHaveAttribute('aria-label', 'Copy output')
  const size = await box.locator('pre').evaluate((pre) => ({
    lines: pre.clientHeight / parseFloat(getComputedStyle(pre).lineHeight),
    scrolls: pre.scrollHeight > pre.clientHeight,
  }))
  expect(size.lines).toBeGreaterThan(11)
  expect(size.lines).toBeLessThan(14)
  expect(size.scrolls).toBe(true)
})

test('Given an open output box When clicking output again Then the box closes', async ({ page }) => {
  // Given
  useHistory([event('09:21', 'failed', 'Exit 1', { out: '1.1-0921-failed.txt' })], { '1.1-0921-failed.txt': 'npm ERR!' })
  const card = await openStep(page)
  await card.locator('.hl .o').click()
  await expect(card.locator('.hl .ob')).toBeVisible()

  // When
  await card.locator('.hl .o').click()

  // Then
  await expect(card.locator('.hl .ob')).toHaveCount(0)
})

test('Given events on two days When opening the step Then times on an earlier day than the last event show their date', async ({
  page,
}) => {
  // Given
  useHistory([
    { ...event('22:40', 'failed', 'Folder exists'), at: at('22:40', '13') },
    event('09:21', 'did', 'Moved it aside'),
    event('09:23', 'checked', 'Folder created'),
  ])

  // When
  const card = await openStep(page)

  // Then
  await expect(card.locator('.hl li .t')).toHaveText(['13 Dec 22:40', '09:21', '09:23'])
})

test('Given a note with code, bold and a runbook link When opening the step Then it renders them like step text', async ({
  page,
}) => {
  // Given
  useHistory([event('09:21', 'note', 'Left `old/` in place; **delete** it once [Ship it](history/1.2) passes')])

  // When
  const card = await openStep(page)

  // Then
  const note = card.locator('.hl li .n')
  await expect(note.locator('code')).toHaveText('old/')
  await expect(note.locator('b')).toHaveText('delete')
  await expect(note.locator('a')).toHaveAttribute('href', '/history/1.2')
})

test('Given an open step When an agent appends an event to the log Then it shows without a reload', async ({ page }) => {
  // Given
  useHistory(FIVE.slice(0, 1))
  const card = await openStep(page)
  await expect(card.locator('.hl li')).toHaveCount(1)

  // When
  appendFileSync(join(folder, 'history.log.jsonl'), line(event('09:30', 'checked', 'Build output present')))

  // Then
  await expect(card.locator('.hl li').last()).toHaveText('09:30Build output present')
})
