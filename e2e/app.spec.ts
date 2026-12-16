import { expect, test, type Page } from '@playwright/test'
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'runbooks')

let folder: string
const onDisk = (file: string) => JSON.parse(readFileSync(join(folder, file), 'utf8'))

test.beforeEach(async ({ request }) => {
  folder = ((await (await request.get('/api/runbooks')).json()) as { folder: string }).folder
  for (const file of readdirSync(folder)) rmSync(join(folder, file), { recursive: true, force: true })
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
  const errors = await openWithErrorLog(page, '/')

  // Then
  await expect(page.locator('.fp')).toHaveText('~/runbooks')
  await expect(page.locator('.fp')).toHaveAttribute('title', folder)
  await expect(page.locator('.rh')).toHaveText(['In progress 1', 'Not started 1'])
  await expect(page.locator('.rg').first().locator('.rn b')).toHaveText(['React repo setup', 'Authentication'])
  await expect(page.locator('.rr').nth(1).locator('.rn > span')).toHaveText('Step 4.2 · Not opened yet')
  await expect(page.locator('.fold')).toContainText('Finished1Show')
  expect(errors).toEqual([])
})

test('Given the root page When pressing / and typing Then the list filters by title and shows the match', async ({
  page,
}) => {
  // Given
  await page.goto('/')
  await expect(page.locator('.rr').first()).toBeVisible()

  // When
  await page.keyboard.press('/')
  await page.keyboard.type('migr')

  // Then
  await expect(page.locator('#q')).toBeFocused()
  await expect(page.locator('.rr .rn b')).toHaveText(['Database migration'])
  await expect(page.locator('.rr mark')).toHaveText('migr')
})

const agentStep = (t: string) => ({ t, w: 'agent', do: 'Do it.', ex: 'It is done.', no: 'Try again.' })
const humanStep = (t: string) => ({ t, w: 'human', do: 'Do it.', ex: 'It is done.', no: 'Try again.' })
const nestedStep = (t: string, rb: string) => ({ t, w: 'runbook', do: `Run **${t}**.`, rb })

function runbook(title: string, sections: object[][], { done = [] as string[], opened = null as string | null } = {}) {
  return {
    title,
    summary: `${title}, a runbook written by the test.`,
    sections: sections.map((steps, i) => ({ n: `Section ${i + 1}`, steps })),
    done,
    opened,
  }
}

// Replaces the folder's runbooks, so the test sees only its own.
function useRunbooks(runbooks: Record<string, object>) {
  for (const file of readdirSync(folder)) rmSync(join(folder, file), { recursive: true, force: true })
  for (const [file, rb] of Object.entries(runbooks)) writeFileSync(join(folder, file), JSON.stringify(rb))
}

async function leftOf(page: Page, title: string) {
  const row = page.locator('.rr', { has: page.locator('.rn b').getByText(title, { exact: true }) })
  return (await row.locator('.rt').boundingBox())!.x
}

test('Given a runbook nested two levels deep When opening the root Then each child sits right under its parent, indented further, with its step id', async ({
  page,
}) => {
  // Given
  useRunbooks({
    'parent.json': runbook('Parent', [[agentStep('Prepare'), nestedStep('Child', 'child.json')]]),
    'child.json': runbook('Child', [[nestedStep('Grandchild', 'grandchild.json'), agentStep('Check')]]),
    'grandchild.json': runbook('Grandchild', [[agentStep('Work')]]),
    'other.json': runbook('Other', [[agentStep('Work')]]),
  })

  // When
  await page.goto('/')

  // Then
  await expect(page.locator('.rh')).toHaveText(['Not started 2'])
  await expect(page.locator('.rr .rn b')).toHaveText(['Other', 'Parent', 'Child', 'Grandchild'])
  await expect(page.locator('.rr .rn > span')).toHaveText([
    'Not opened yet',
    'Not opened yet',
    'Step 1.2 · Not opened yet',
    'Step 1.1 · Not opened yet',
  ])
  expect(await leftOf(page, 'Other')).toBe(await leftOf(page, 'Parent'))
  expect(await leftOf(page, 'Child')).toBeGreaterThan(await leftOf(page, 'Parent'))
  expect(await leftOf(page, 'Grandchild')).toBeGreaterThan(await leftOf(page, 'Child'))
})

test('Given an untouched parent whose child has one tick When opening the root Then the whole family is in progress', async ({
  page,
}) => {
  // Given
  useRunbooks({
    'parent.json': runbook('Parent', [[agentStep('Prepare'), nestedStep('Child', 'child.json')]]),
    'child.json': runbook('Child', [[agentStep('First'), agentStep('Second')]], { done: ['1.1'] }),
  })

  // When
  await page.goto('/')

  // Then
  await expect(page.locator('.rh')).toHaveText(['In progress 1'])
  await expect(page.locator('.rr .rn b')).toHaveText(['Parent', 'Child'])
})

test('Given an older parent whose child was opened last When opening the root Then that family sorts above a runbook opened in between', async ({
  page,
}) => {
  // Given
  useRunbooks({
    'between.json': runbook('Between', [[agentStep('Work')]], { opened: '2026-03-01T10:00:00Z' }),
    'parent.json': runbook('Parent', [[nestedStep('Child', 'child.json')]], { opened: '2026-01-01T10:00:00Z' }),
    'child.json': runbook('Child', [[agentStep('Work')]], { opened: '2026-06-01T10:00:00Z' }),
  })

  // When
  await page.goto('/')

  // Then
  await expect(page.locator('.rr .rn b')).toHaveText(['Parent', 'Child', 'Between'])
})

test('Given a finished child under an unfinished parent When opening the root Then the child shows under it with a ✓ and its own counts', async ({
  page,
}) => {
  // Given
  useRunbooks({
    'parent.json': runbook('Parent', [[agentStep('Prepare'), nestedStep('Child', 'child.json')]]),
    'child.json': runbook('Child', [[agentStep('Work'), humanStep('Approve')]], { done: ['1.1', '1.2'] }),
  })

  // When
  await page.goto('/')

  // Then
  await expect(page.locator('.rh')).toHaveText(['In progress 1'])
  await expect(page.locator('.fold')).toHaveCount(0)
  const child = page.locator('.rr').nth(1)
  await expect(child.locator('.rn b')).toHaveText('Child')
  await expect(child).toHaveClass(/\bdone\b/)
  await expect(child.locator('.rf')).toHaveText('✓')
  await expect(child.locator('.rc')).toHaveText('11')
  await expect(page.locator('.rr').nth(0).locator('.rf')).toHaveText('1/2')
})

test('Given a match two levels down When searching Then it shows under its ancestors and only its title is highlighted', async ({
  page,
}) => {
  // Given
  useRunbooks({
    'parent.json': runbook('Parent', [[nestedStep('Child', 'child.json')]]),
    'child.json': runbook('Child', [[nestedStep('Deploy keys', 'keys.json')]]),
    'keys.json': runbook('Deploy keys', [[agentStep('Work')]]),
    'other.json': runbook('Other', [[agentStep('Work')]]),
  })
  await page.goto('/')
  await expect(page.locator('.rr')).toHaveCount(4)

  // When
  await page.locator('#q').fill('keys')

  // Then
  await expect(page.locator('.rr .rn b')).toHaveText(['Parent', 'Child', 'Deploy keys'])
  await expect(page.locator('.rr mark')).toHaveText(['keys'])
})

test('Given a runbook with no human steps When opening the root Then its human count of 0 is at full colour', async ({
  page,
}) => {
  // Given
  useRunbooks({ 'agents.json': runbook('Agents only', [[agentStep('Work')]]) })

  // When
  await page.goto('/')

  // Then
  await expect(page.locator('.rr .rc .h')).toHaveText('0')
  await expect(page.locator('.rr .rc .h')).toHaveCSS('opacity', '1')
})

test('Given a section with no human steps When opening its runbook Then its human count of 0 in the index is at full colour', async ({
  page,
}) => {
  // Given
  useRunbooks({ 'agents.json': runbook('Agents only', [[agentStep('Work')]]) })

  // When
  await page.goto('/agents')

  // Then
  await expect(page.locator('#ix .xr .xc .h')).toHaveText('0')
  await expect(page.locator('#ix .xr .xc .h')).toHaveCSS('opacity', '1')
})

test('Given a finished and an unfinished section When opening the runbook Then only the finished section’s index row is faint', async ({
  page,
}) => {
  // Given
  useRunbooks({
    'two.json': runbook('Two sections', [[agentStep('First')], [agentStep('Second')]], { done: ['1.1'] }),
  })

  // When
  await page.goto('/two')

  // Then
  const rows = page.locator('#ix .xr')
  await expect(rows.nth(0).locator('.xf')).toHaveText('✓')
  expect(Number(await rows.nth(0).evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(1)
  await expect(rows.nth(1)).toHaveCSS('opacity', '1')
})


test('Given a section with a reason When opening its runbook Then the reason shows right under the section heading after a bold Why: label', async ({
  page,
}) => {
  // Given
  const rb = runbook('Reasons', [[agentStep('First')], [agentStep('Second')]])
  Object.assign(rb.sections[1], { y: 'The `dist` folder from section 1 is what **this** section ships.' })
  useRunbooks({ 'reasons.json': rb })

  // When
  await page.goto('/reasons')

  // Then
  const reason = page.locator('#g1 > .gh + p.gy')
  await expect(reason).toHaveText('Why: The dist folder from section 1 is what this section ships.')
  await expect(reason.locator('b').first()).toHaveText('Why:')
  await expect(reason.locator('b').first()).toHaveCSS('font-weight', '600')
  await expect(reason.locator('code')).toHaveText('dist')
  await expect(page.locator('#g0 .gy')).toHaveCount(0)
})

test('Given a runbook When ticking a step Then the file on disk holds the step id and the time it was opened', async ({
  page,
}) => {
  // Given
  await page.goto('/mobile-app-release')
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
  await page.goto('/react-repo-setup')

  // Then
  await expect(page.locator('.cd')).toHaveCount(13)
  await expect(page.locator('.cd .bd:visible')).toHaveCount(0)
})

test('Given a closed step When clicking its title Then its body opens', async ({ page }) => {
  // Given
  await page.goto('/react-repo-setup')
  await expect(page.locator('#c2\\.2 .bd')).toBeHidden()

  // When
  await page.locator('#c2\\.2 .ttl').click()

  // Then
  await expect(page.locator('#c2\\.2 .bd')).toBeVisible()
})

test('Given the pointer over a step and nothing selected When pressing the copy shortcut Then the clipboard holds the step name and a toast shows it', async ({
  page,
  context,
}) => {
  // Given
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/react-repo-setup')
  await page.locator('#c2\\.2 .ttl').hover()

  // When
  await page.keyboard.press('ControlOrMeta+c')

  // Then
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('react-repo-setup.json › 2.2 Install dependencies')
  await expect(page.locator('.toast')).toContainText('react-repo-setup.json › 2.2 Install dependencies')
  await expect(page.locator('#c2\\.2 .bd')).toBeHidden()
})

test('Given a step in a nested runbook When copying its name Then the name starts at the parent runbook', async ({ page, context }) => {
  // Given
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/authentication')
  await page.locator('#c1\\.1 .ttl').hover()

  // When
  await page.keyboard.press('ControlOrMeta+c')

  // Then
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'react-repo-setup.json › 4.2 authentication.json › 1.1 Create the OIDC app',
  )
})

test('Given text selected over a step When pressing the copy shortcut Then the selected text is copied as usual', async ({ page, context }) => {
  // Given
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/react-repo-setup')
  await page.locator('h1').selectText()
  await page.locator('#c2\\.2 .ttl').hover()

  // When
  await page.keyboard.press('ControlOrMeta+c')

  // Then
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('React repo setup')
  await expect(page.locator('.toast')).toBeHidden()
})

test('Given the pointer over no step When pressing the copy shortcut Then nothing is copied and no toast shows', async ({ page, context }) => {
  // Given
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/react-repo-setup')
  await page.evaluate(() => navigator.clipboard.writeText('before'))
  await page.locator('h1').hover()

  // When
  await page.keyboard.press('ControlOrMeta+c')

  // Then
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('before')
  await expect(page.locator('.toast')).toBeHidden()
})

test('Given a runbook When ticking steps in quick succession Then the file on disk holds every tick', async ({ page }) => {
  // Given
  await page.goto('/react-repo-setup')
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
  await page.goto('/react-repo-setup')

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
  await page.goto('/')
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
  await page.goto('/react-repo-setup')

  // When
  await page.locator('#k4\\.2').click()
  await expect(page.locator('.crumb')).toHaveText('All runbooks›React repo setup›4.2 Set up authentication')
  for (const id of ['2.2', '2.3', '3.1']) await page.locator(`#k${id.replace('.', '\\.')}`).check()
  await page.locator('.crumb a').nth(1).click()

  // Then
  await expect(page).toHaveURL(/\/react-repo-setup\/4\.2$/)
  await expect(page.locator('#k4\\.2')).toBeChecked()
  expect(onDisk('react-repo-setup.json').done).not.toContain('4.2')
})

test('Given a nested runbook When it renders Then its breadcrumb links share the blue of the root row icon', async ({ page }) => {
  // Given
  await page.goto('/')
  const iconColor = await page.locator('.rr .rt').first().evaluate((el) => getComputedStyle(el).color)

  // When
  await page.goto('/authentication')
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
  await page.goto('/react-repo-setup')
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
  await page.goto('/')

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
  await page.goto('/')

  // Then
  await expect(page).toHaveTitle('Runbooks')
})

test('Given a runbook When opening it Then the tab title is its title', async ({ page }) => {
  // When
  await page.goto('/react-repo-setup')

  // Then
  await expect(page).toHaveTitle('React repo setup')
})

test('Given a nested runbook When opening it Then the tab title is its own title, not its parent’s', async ({ page }) => {
  // When
  await page.goto('/authentication')

  // Then
  await expect(page).toHaveTitle('Authentication')
})

test('Given a runbook page When following the breadcrumb to all runbooks Then the tab title is Runbooks again', async ({
  page,
}) => {
  // Given
  await page.goto('/authentication')
  await expect(page).toHaveTitle('Authentication')

  // When
  await page.locator('.crumb a').first().click()

  // Then
  await expect(page).toHaveURL(/:2665\/$/)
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
  await page.goto('/links')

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
  await page.goto('/links')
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
  await page.goto('/links')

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
  await page.goto('/links')
  await page.locator('#c1\\.1 .ttl').click()
  await expect(page.locator('#c1\\.1 .bd')).toBeVisible()

  // When
  const popup = page.waitForEvent('popup')
  await page.locator('#c1\\.1 .do p a').first().click()

  // Then
  expect((await popup).url()).toBe('https://github.com/new')
  await expect(page.locator('#c1\\.1 .bd')).toBeVisible()
})

test('Given the root page When clicking a runbook row Then the runbook opens at its path without reloading the page', async ({
  page,
}) => {
  // Given
  await page.goto('/')
  const row = page.locator('.rr', { hasText: 'Database migration' })
  await page.locator('.fold').click()
  await expect(row).toHaveAttribute('href', '/database-migration')
  await page.evaluate(() => ((window as unknown as { loadedOnce: boolean }).loadedOnce = true))

  // When
  await row.click()

  // Then
  await expect(page).toHaveURL(/:2665\/database-migration$/)
  await expect(page.locator('h1')).toHaveText('Database migration')
  expect(await page.evaluate(() => (window as unknown as { loadedOnce?: boolean }).loadedOnce)).toBe(true)
})

test('Given a runbook opened from the root page When going back Then the root page shows again', async ({ page }) => {
  // Given
  await page.goto('/')
  await page.locator('.rr .rn b', { hasText: /^React repo setup$/ }).click()
  await expect(page.locator('h1')).toHaveText('React repo setup')

  // When
  await page.goBack()

  // Then
  await expect(page).toHaveURL(/:2665\/$/)
  await expect(page.locator('h1')).toHaveText('Runbooks')
})

test('Given the path of a step When opening it Then the step is in view and glows', async ({ page }) => {
  // When
  await page.goto('/react-repo-setup/3.3')

  // Then
  await expect(page.locator('#c3\\.3')).toHaveClass(/\bflash\b/)
  await expect(page.locator('#c3\\.3')).toBeInViewport()
})

test('Given an old hash link to a step When opening it Then the address becomes the step path and the step glows', async ({
  page,
}) => {
  // When
  await page.goto('/#/react-repo-setup.json/3.3')

  // Then
  await expect(page).toHaveURL(/:2665\/react-repo-setup\/3\.3$/)
  await expect(page.locator('#c3\\.3')).toHaveClass(/\bflash\b/)
})

test('Given an old hash link to a runbook When opening it Then the address becomes the runbook path', async ({ page }) => {
  // When
  await page.goto('/#/authentication.json')

  // Then
  await expect(page).toHaveURL(/:2665\/authentication$/)
  await expect(page.locator('h1')).toHaveText('Authentication')
})

test('Given a nested runbook When it renders Then its breadcrumb links point at the root and the parent step', async ({
  page,
}) => {
  // When
  await page.goto('/authentication')

  // Then
  await expect(page.locator('.crumb a')).toHaveCount(2)
  await expect(page.locator('.crumb a').nth(0)).toHaveAttribute('href', '/')
  await expect(page.locator('.crumb a').nth(1)).toHaveAttribute('href', '/react-repo-setup/4.2')
})

test('Given a runbook step When opening it Then Open runbook links to the nested runbook path', async ({ page }) => {
  // Given
  await page.goto('/react-repo-setup')

  // When
  await page.locator('#c4\\.2 .ttl').click()

  // Then
  await expect(page.locator('#c4\\.2 .rbo')).toHaveAttribute('href', '/authentication')
})

function writeRunbookLinkRunbook() {
  const runbook = onDisk('mobile-app-release.json')
  Object.assign(runbook.sections[0].steps[0], {
    do: 'Set up [sign-in](authentication) and check [the **routes**](react-repo-setup/3.3).',
    ex: 'Billing is in [billing](billing-setup).',
  })
  writeFileSync(join(folder, 'links.json'), JSON.stringify({ ...runbook, title: 'Links' }))
}

test('Given a step with runbook links When opening it Then they link to the runbook paths in the same tab, in the accent colour', async ({
  page,
}) => {
  // Given
  writeRunbookLinkRunbook()
  await page.goto('/links')
  const accent = await page.locator('.crumb a').first().evaluate((el) => getComputedStyle(el).color)

  // When
  await page.locator('#c1\\.1 .ttl').click()

  // Then
  const links = page.locator('#c1\\.1 .do p a')
  await expect(links).toHaveCount(2)
  await expect(links.nth(0)).toHaveAttribute('href', '/authentication')
  await expect(links.nth(0)).not.toHaveAttribute('target', /.*/)
  await expect(links.nth(1)).toHaveAttribute('href', '/react-repo-setup/3.3')
  await expect(links.nth(1).locator('b')).toHaveText('routes')
  await expect(links.nth(0)).toHaveCSS('color', accent)
})

test('Given a link to a runbook that is not in the folder When opening the step Then it shows as plain text', async ({
  page,
}) => {
  // Given
  writeRunbookLinkRunbook()
  await page.goto('/links')

  // When
  await page.locator('#c1\\.1 .ttl').click()

  // Then
  await expect(page.locator('#c1\\.1 .ex p')).toHaveText('Billing is in [billing](billing-setup).')
  await expect(page.locator('#c1\\.1 .ex p a')).toHaveCount(0)
})

test('Given an open step When clicking a link to a step of another runbook Then that runbook opens at the glowing step', async ({
  page,
}) => {
  // Given
  writeRunbookLinkRunbook()
  await page.goto('/links')
  await page.locator('#c1\\.1 .ttl').click()

  // When
  await page.locator('#c1\\.1 .do p a').nth(1).click()

  // Then
  await expect(page).toHaveURL(/:2665\/react-repo-setup\/3\.3$/)
  await expect(page.locator('h1')).toHaveText('React repo setup')
  await expect(page.locator('#c3\\.3')).toHaveClass(/\bflash\b/)
})

test('Given an open step When ctrl-clicking a runbook link in it Then the runbook opens in a new tab and the step stays open', async ({
  page,
  context,
}) => {
  // Given
  writeRunbookLinkRunbook()
  await page.goto('/links')
  await page.locator('#c1\\.1 .ttl').click()
  await expect(page.locator('#c1\\.1 .bd')).toBeVisible()

  // When
  const opened = context.waitForEvent('page')
  await page.locator('#c1\\.1 .do p a').first().click({ modifiers: ['ControlOrMeta'] })

  // Then
  const tab = await opened
  await tab.waitForLoadState()
  expect(tab.url()).toMatch(/:2665\/authentication$/)
  await expect(page).toHaveURL(/:2665\/links$/)
  await expect(page.locator('#c1\\.1 .bd')).toBeVisible()
})
