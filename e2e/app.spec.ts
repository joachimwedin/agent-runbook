import { expect, test, type Page } from '@playwright/test'
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'runbooks')

let folder: string
const onDisk = (file: string) => JSON.parse(readFileSync(join(folder, file), 'utf8'))

test.beforeEach(async ({ request }) => {
  folder = ((await (await request.get('/api/runbooks')).json()) as { folder: string }).folder
  for (const file of readdirSync(folder)) rmSync(join(folder, file))
  cpSync(FIXTURES, folder, { recursive: true })
})

async function openWithErrorLog(page: Page, path: string): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(path)
  return errors
}

test('Given the fixture folder inside home When opening the root Then it lists every runbook by status under the folder path with home as ~, without errors', async ({
  page,
}) => {
  // When
  const errors = await openWithErrorLog(page, '/#/')

  // Then
  await expect(page.locator('.fp')).toHaveText('~/runbooks')
  await expect(page.locator('.fp')).toHaveAttribute('title', folder)
  await expect(page.locator('.rh')).toHaveText(['In progress 2', 'Not started 1'])
  await expect(page.locator('.rg').first().locator('.rn b')).toHaveText(['Authentication', 'React repo setup'])
  await expect(page.locator('.rr').nth(0).locator('.rn > span')).toHaveText('Inside React repo setup · step 4.2')
  await expect(page.locator('.fold')).toContainText('Finished1Show')
  expect(errors).toEqual([])
})

test('Given the root page When pressing / and typing Then the list filters by title and shows the match', async ({
  page,
}) => {
  // Given
  await page.goto('/#/')
  await expect(page.locator('.rr').first()).toBeVisible()

  // When
  await page.keyboard.press('/')
  await page.keyboard.type('migr')

  // Then
  await expect(page.locator('#q')).toBeFocused()
  await expect(page.locator('.rr .rn b')).toHaveText(['Database migration'])
  await expect(page.locator('.rr mark')).toHaveText('migr')
})

test('Given a runbook When ticking a step Then the file on disk holds the step id and the time it was opened', async ({
  page,
}) => {
  // Given
  await page.goto('/#/mobile-app-release.json')
  await expect(page.locator('#cnt')).toHaveText('0 of 3 steps')

  // When
  await page.locator('#k1\\.2').check()

  // Then
  await expect.poll(() => onDisk('mobile-app-release.json').done).toEqual(['1.2'])
  expect(typeof onDisk('mobile-app-release.json').opened).toBe('string')
})

test('Given a runbook with finished and unfinished steps When opening it Then every step shows only its title', async ({
  page,
}) => {
  // When
  await page.goto('/#/react-repo-setup.json')

  // Then
  await expect(page.locator('.cd')).toHaveCount(13)
  await expect(page.locator('.cd .bd:visible')).toHaveCount(0)
})

test('Given a closed step When clicking its title Then its body opens', async ({ page }) => {
  // Given
  await page.goto('/#/react-repo-setup.json')
  await expect(page.locator('#c2\\.2 .bd')).toBeHidden()

  // When
  await page.locator('#c2\\.2 .ttl').click()

  // Then
  await expect(page.locator('#c2\\.2 .bd')).toBeVisible()
})

test('Given a runbook When ticking steps in quick succession Then the file on disk holds every tick', async ({ page }) => {
  // Given
  await page.goto('/#/react-repo-setup.json')
  await expect(page.locator('#cnt')).toHaveText('3 of 13 steps')

  // When
  for (const id of ['2.2', '2.3', '2.4', '3.1', '3.2']) await page.locator(`#k${id.replace('.', '\\.')}`).check()

  // Then
  await expect
    .poll(() => onDisk('react-repo-setup.json').done.sort())
    .toEqual(['1.1', '1.2', '2.1', '2.2', '2.3', '2.4', '3.1', '3.2'])
})

test('Given a runbook When ticking the last open step of a section Then it reads Complete, gets a ✓ in the index and stays open', async ({
  page,
}) => {
  // Given
  await page.goto('/#/react-repo-setup.json')

  // When
  for (const id of ['2.2', '2.3', '2.4']) await page.locator(`#k${id.replace('.', '\\.')}`).check()

  // Then
  await expect(page.locator('#h1 .gst')).toHaveText('Complete')
  await expect(page.locator('#ix .xr').nth(1).locator('.xf')).toHaveText('✓')
  await expect(page.locator('#g1 .cd')).toHaveCount(4)
})

test('Given the root page is open When an agent writes a new runbook into the folder Then it appears without a reload', async ({
  page,
}) => {
  // Given
  await page.goto('/#/')
  await expect(page.locator('.rr')).toHaveCount(3)

  // When
  const runbook = { ...onDisk('mobile-app-release.json'), title: 'Written by an agent' }
  writeFileSync(join(folder, 'written-by-an-agent.json'), JSON.stringify(runbook))

  // Then
  await expect(page.locator('.rr .rn b', { hasText: 'Written by an agent' })).toBeVisible({ timeout: 3000 })
})

test('Given a parent runbook When finishing its nested runbook and going back Then the parent opens at its step, ticked', async ({
  page,
}) => {
  // Given
  await page.goto('/#/react-repo-setup.json')

  // When
  await page.locator('#k4\\.2').click()
  await expect(page.locator('.crumb')).toHaveText('All runbooks›React repo setup›4.2 Set up authentication')
  for (const id of ['2.2', '2.3', '3.1']) await page.locator(`#k${id.replace('.', '\\.')}`).check()
  await page.locator('.crumb a').nth(1).click()

  // Then
  await expect(page).toHaveURL(/#\/react-repo-setup\.json\/4\.2$/)
  await expect(page.locator('#k4\\.2')).toBeChecked()
  expect(onDisk('react-repo-setup.json').done).not.toContain('4.2')
})

test('Given a nested runbook When it renders Then its breadcrumb links share the blue of the root row icon', async ({ page }) => {
  // Given
  await page.goto('/#/')
  const iconColor = await page.locator('.rr .rt').first().evaluate((el) => getComputedStyle(el).color)

  // When
  await page.goto('/#/authentication.json')
  const links = page.locator('.crumb a')
  await expect(links).toHaveCount(2)

  // Then
  for (const link of await links.all()) await expect(link).toHaveCSS('color', iconColor)
  await expect(page.locator('.crumb .cur')).not.toHaveCSS('color', iconColor)
})

test('Given a runbook at 390px When it renders Then nothing scrolls sideways', async ({ page }) => {
  // Given
  await page.setViewportSize({ width: 390, height: 844 })

  // When
  await page.goto('/#/react-repo-setup.json')
  await expect(page.locator('#ix .xr').first()).toBeVisible()

  // Then
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  expect(overflow).toBe(false)
})

test('Given the app When opening it Then it links an SVG tab icon that the server serves as SVG', async ({
  page,
  request,
}) => {
  // Given
  await page.goto('/#/')

  // When
  const icon = page.locator('head link[rel="icon"]')
  const href = await icon.getAttribute('href')
  const res = await request.get(new URL(href ?? '', page.url()).href)

  // Then
  await expect(icon).toHaveAttribute('type', 'image/svg+xml')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toBe('image/svg+xml')
  expect(await res.text()).toContain('<svg')
})

test('Given the root page When it renders Then the tab title is Runbooks', async ({ page }) => {
  // When
  await page.goto('/#/')

  // Then
  await expect(page).toHaveTitle('Runbooks')
})

test('Given a runbook When opening it Then the tab title is its title', async ({ page }) => {
  // When
  await page.goto('/#/react-repo-setup.json')

  // Then
  await expect(page).toHaveTitle('React repo setup')
})

test('Given a nested runbook When opening it Then the tab title is its own title, not its parent’s', async ({ page }) => {
  // When
  await page.goto('/#/authentication.json')

  // Then
  await expect(page).toHaveTitle('Authentication')
})

test('Given a runbook page When following the breadcrumb to all runbooks Then the tab title is Runbooks again', async ({
  page,
}) => {
  // Given
  await page.goto('/#/authentication.json')
  await expect(page).toHaveTitle('Authentication')

  // When
  await page.locator('.crumb a').first().click()

  // Then
  await expect(page).toHaveURL(/#\/$/)
  await expect(page).toHaveTitle('Runbooks')
})

function writeLinkRunbook() {
  const runbook = onDisk('mobile-app-release.json')
  Object.assign(runbook.sections[0].steps[0], {
    do: 'Create the repo on [GitHub `new`](https://github.com/new) and read [the **docs**](http://example.com/docs).',
    ex: 'Nothing happens at [bad](javascript:alert(1)).',
  })
  writeFileSync(join(folder, 'links.json'), JSON.stringify({ ...runbook, title: 'Links' }))
}

test('Given a step with Markdown links When opening it Then http(s) links open in a new tab and keep their inline formatting', async ({
  page,
}) => {
  // Given
  writeLinkRunbook()
  await page.goto('/#/links.json')

  // When
  await page.locator('#c1\\.1 .ttl').click()

  // Then
  const links = page.locator('#c1\\.1 .do p a')
  await expect(links).toHaveCount(2)
  await expect(links.nth(0)).toHaveAttribute('href', 'https://github.com/new')
  await expect(links.nth(0)).toHaveAttribute('target', '_blank')
  await expect(links.nth(0)).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(links.nth(0).locator('code')).toHaveText('new')
  await expect(links.nth(1)).toHaveAttribute('href', 'http://example.com/docs')
  await expect(links.nth(1).locator('b')).toHaveText('docs')
})

test('Given a step link When it renders Then it has the accent colour of the breadcrumb links and underlines on hover', async ({
  page,
}) => {
  // Given
  writeLinkRunbook()
  await page.goto('/#/links.json')
  const accent = await page.locator('.crumb a').first().evaluate((el) => getComputedStyle(el).color)
  await page.locator('#c1\\.1 .ttl').click()
  const link = page.locator('#c1\\.1 .do p a').first()
  await expect(link).toHaveCSS('text-decoration-line', 'none')

  // When
  await link.hover()

  // Then
  await expect(link).toHaveCSS('color', accent)
  await expect(link).toHaveCSS('text-decoration-line', 'underline')
})

test('Given a Markdown link to a javascript: URL When opening the step Then it shows as plain text, not a link', async ({
  page,
}) => {
  // Given
  writeLinkRunbook()
  await page.goto('/#/links.json')

  // When
  await page.locator('#c1\\.1 .ttl').click()

  // Then
  await expect(page.locator('#c1\\.1 .ex p')).toHaveText('Nothing happens at [bad](javascript:alert(1)).')
  await expect(page.locator('#c1\\.1 .ex p a')).toHaveCount(0)
})

test('Given an open step When clicking a link in it Then the link opens in a new tab and the step stays open', async ({
  page,
  context,
}) => {
  // Given
  await context.route('https://github.com/**', (route) => route.fulfill({ body: 'stub' }))
  writeLinkRunbook()
  await page.goto('/#/links.json')
  await page.locator('#c1\\.1 .ttl').click()
  await expect(page.locator('#c1\\.1 .bd')).toBeVisible()

  // When
  const popup = page.waitForEvent('popup')
  await page.locator('#c1\\.1 .do p a').first().click()

  // Then
  expect((await popup).url()).toBe('https://github.com/new')
  await expect(page.locator('#c1\\.1 .bd')).toBeVisible()
})
