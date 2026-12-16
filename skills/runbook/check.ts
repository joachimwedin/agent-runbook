// Browser check of the runbook app against a folder of runbooks: the design's end-to-end acceptance check.
// Usage: PLAYWRIGHT=<path to playwright-core> node check.ts <runbooks folder>
// Copies the folder and serves the copy with the repo's server on a free port, so the real files are never written.
// Needs the app built (`npm run build` in the repo). Prints PASS, FAIL or SKIP per check; exits 1 on any FAIL,
// 2 when the server or the browser can't start.
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import type { BrowserType } from 'playwright-core'
import type { Runbook, Step } from '../../schema/runbook.ts'

type NumberedStep = Step & { id: string }

const require = createRequire(import.meta.url)
const REPO = join(import.meta.dirname, '..', '..')
const [dir] = process.argv.slice(2)
if (!dir) { console.error('usage: node check.ts <runbooks folder>'); process.exit(2) }
if (!existsSync(join(REPO, 'dist', 'index.html'))) { console.error(`the app is not built: run npm run build in ${REPO}`); process.exit(2) }
let chromium: BrowserType
try { ({ chromium } = require(process.env.PLAYWRIGHT || 'playwright-core')) }
catch { console.error('playwright-core not found: set PLAYWRIGHT to its folder'); process.exit(2) }

const copy = join(mkdtempSync(join(tmpdir(), 'runbook-check-')), 'runbooks')
cpSync(dir, copy, { recursive: true })
const files: Record<string, Runbook> = Object.fromEntries(readdirSync(copy).filter(f => f.endsWith('.json'))
  .map((f) => [f, JSON.parse(readFileSync(join(copy, f), 'utf8'))]))
const disk = (f: string): Runbook => JSON.parse(readFileSync(join(copy, f), 'utf8'))
const names = Object.keys(files)
const ids = (rb: Runbook): NumberedStep[] => rb.sections.flatMap((s, i) => s.steps.map((st, j) => ({ ...st, id: `${i + 1}.${j + 1}` })))
const path = (f: string, id?: string) => encodeURIComponent(f.replace(/\.json$/, '')) + (id ? `/${id}` : '')
const parentOf = (f: string) => names.find(p => ids(files[p]).some(s => s.w === 'runbook' && s.rb === f))
const finished = (f: string): boolean => ids(files[f]).every(s => s.w === 'runbook' ? finished(s.rb) : files[f].done.includes(s.id))
const doneCount = (f: string) => ids(files[f]).filter(s => s.w === 'runbook' ? finished(s.rb) : files[f].done.includes(s.id)).length
const parent = names.find(f => !parentOf(f) && ids(files[f]).some(s => s.w === 'runbook'))
const main = parent || names.find(f => !parentOf(f)) || names[0]
const rb = files[main]
const total = ids(rb).length

const server = spawn(process.execPath, [join(REPO, 'server', 'main.ts')], {
  env: { ...process.env, RUNBOOKS_DIR: copy, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
})
const url = await new Promise<string | null>(resolve => {
  let out = ''
  server.stdout.on('data', d => { out += d; const m = out.match(/at (http:\/\/\S+)/); if (m) resolve(m[1] + '/') })
  server.on('exit', () => resolve(null))
})
process.on('exit', () => { server.kill(); rmSync(join(copy, '..'), { recursive: true, force: true }) })
if (!url) { console.error('the server did not start'); process.exit(2) }

const results: string[] = []
const ok = (name: string, pass: boolean, detail: string | null) => { const r = pass ? `PASS ${name}` : `FAIL ${name}  -> ${detail}`; results.push(r); console.log(r) }
const skip = (name: string, why: string) => { const r = `SKIP ${name}  (${why})`; results.push(r); console.log(r) }

const browser = await chromium.launch().catch(e => { console.error(String(e)); process.exit(2) })
const pg = await browser.newPage({ viewport: { width: 1280, height: 900 } })
pg.setDefaultTimeout(10000)
const errors: string[] = []
pg.on('pageerror', e => errors.push(String(e)))
pg.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
const settle = () => pg.waitForTimeout(300)

// Root page
await pg.goto(url)
await pg.waitForSelector('#rl .rr, #rl [data-fold], #rl .fold')
// Group headings count top-level runbooks; each child is a row under its parent.
const tops = names.filter(f => !parentOf(f))
const fin = tops.filter(finished).length
const groups = await pg.$$eval('.rh', hs => hs.map(h => +h.querySelector('b')!.textContent!))
const foldCount = await pg.$eval('.fold .ok', e => +e.textContent!).catch(() => 0)
if (await pg.$('.fold[aria-expanded="false"]')) await pg.click('.fold')
const rootRows = await pg.$$eval('#rl .rr', rs => rs.length)
ok('root lists every runbook in groups', groups.reduce((a, b) => a + b, 0) + foldCount === tops.length && foldCount === fin && rootRows === names.length,
  JSON.stringify({ groups, foldCount, rootRows, files: names.length, topLevel: tops.length, finished: fin }))
const home = homedir()
const label = copy.startsWith(home + sep) ? '~' + copy.slice(home.length) : copy
const fp = { text: (await pg.textContent('.fp'))!.trim(), title: await pg.getAttribute('.fp', 'title') }
ok('root shows the folder path', fp.text === label && fp.title === copy, JSON.stringify(fp))
await pg.keyboard.press('/')
ok('/ focuses search', await pg.evaluate(() => document.activeElement?.id === 'q'), 'focus elsewhere')
const word = rb.title.split(' ')[0]
await pg.keyboard.type(word)
await settle()
const shown = await pg.$$eval('.rr b', bs => bs.map(b => b.textContent))
const want = names.filter(f => files[f].title.toLowerCase().includes(word.toLowerCase())).length
ok('search filters by title', shown.length === want && shown.includes(rb.title), JSON.stringify({ word, shown, want }))
await pg.fill('#q', '')

// Runbook page
await pg.goto(url + path(main))
await pg.waitForSelector('#ix .xr')
const crumb = await pg.$$eval('.crumb > *', es => es.map(e => e.textContent).filter(t => t !== '›'))
ok('breadcrumb', JSON.stringify(crumb) === JSON.stringify(['All runbooks', rb.title]), JSON.stringify(crumb))
const rows = await pg.$$eval('#ix .xr', rs => rs.map(r => ({
  name: r.querySelector('.xtt')!.textContent, s: r.querySelector('.xsm')?.textContent,
  agent: +r.querySelector('.xc .a')!.textContent!, human: +r.querySelector('.xc .h')!.textContent!,
})))
ok('index lists every section with its summary', rows.length === rb.sections.length
  && rows.every((r, i) => r.name === rb.sections[i].n && r.s === rb.sections[i].s), JSON.stringify(rows.map(r => r.name)))
ok('index Agent/Human counts', rb.sections.every((s, i) => rows[i]
  && rows[i].agent === s.steps.filter(x => x.w === 'agent').length
  && rows[i].human === s.steps.filter(x => x.w === 'human').length), JSON.stringify(rows))
const reasons = await pg.$$eval('.grp', gs => gs.map(g => g.querySelector(':scope > .gh + .gy')?.textContent))
ok('every section shows its reason under its heading', reasons.length === rb.sections.length
  && reasons.every(r => r && r.startsWith('Why: ') && r.length > 'Why: '.length), JSON.stringify(reasons))
const startDone = doneCount(main)
ok('header count', (await pg.textContent('#cnt')) === `${startDone} of ${total} steps`, await pg.textContent('#cnt'))

const first = ids(rb).filter(s => s.id.startsWith('1.') && s.w !== 'runbook' && !rb.done.includes(s.id))
for (const s of first) await pg.click(`#k${s.id.replace('.', '\\.')}`)
await settle()
const afterTick = startDone + first.length
ok('ticking raises the count', (await pg.textContent('#cnt')) === `${afterTick} of ${total} steps`, await pg.textContent('#cnt'))
const saved = disk(main)
ok('ticks are written to the file', first.every(s => saved.done.includes(s.id)) && typeof saved.opened === 'string',
  JSON.stringify({ done: saved.done, opened: saved.opened }))
ok('finished section stays in place', await pg.$$eval('#g0 .cd', cs => cs.every(c => (c as HTMLElement).offsetHeight > 0)), 'a card of section 1 is hidden')

await pg.evaluate(() => scrollTo(0, 1200))
await settle()
const sticky = await pg.evaluate(() => ({ title: document.querySelector('h1')!.getBoundingClientRect().bottom, bar: document.querySelector('.pg')!.getBoundingClientRect().top }))
const scrolls = await pg.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1200)
if (!scrolls) skip('title scrolls away, progress header stays', 'the page is too short to scroll')
else ok('title scrolls away, progress header stays', sticky.title < 0 && Math.abs(sticky.bar) < 1, JSON.stringify(sticky))

// Nested runbook
const nest = ids(rb).find(s => s.w === 'runbook')
if (!nest) skip('nested runbook', 'no runbook step in the folder')
else {
  const sel = `#c${nest.id.replace('.', '\\.')}`
  // Cards start closed; the header opens one, except on its checkbox, which on a runbook step opens the runbook.
  await pg.click(`${sel} .ttl`)
  await pg.waitForSelector(`${sel} .rbo`, { state: 'visible' })
  await pg.click(`${sel} .rbo`)
  await pg.waitForSelector('.crumb a:nth-of-type(2)')
  ok('nested runbook opens at its path', pg.url() === url + path(nest.rb), pg.url())
  const child = files[nest.rb]
  const c = await pg.$$eval('.crumb > *', es => es.map(e => e.textContent).filter(t => t !== '›'))
  ok('nested breadcrumb names parent and step', JSON.stringify(c) === JSON.stringify(['All runbooks', rb.title, `${nest.id} ${nest.t}`]), JSON.stringify(c))
  for (const s of ids(child).filter(s => s.w !== 'runbook' && !child.done.includes(s.id))) await pg.click(`#k${s.id.replace('.', '\\.')}`)
  await settle()
  await pg.click('.crumb a:nth-of-type(2)')
  await pg.waitForSelector(sel)
  await settle()
  ok('breadcrumb returns to the parent step path', pg.url() === url + path(main, nest.id), pg.url())
  ok('finishing the nested runbook ticks its step', await pg.isChecked(`#k${nest.id.replace('.', '\\.')}`), 'runbook step not ticked')
}

// Reload
const before = await pg.textContent('#cnt')
await pg.reload()
await pg.waitForSelector('#ix .xr')
ok('progress survives a reload', (await pg.textContent('#cnt')) === before, `${await pg.textContent('#cnt')} vs ${before}`)

// Narrow screen
await pg.setViewportSize({ width: 390, height: 844 })
for (const t of await pg.$$('.cd .ttl')) await t.click()
await settle()
ok('every card opens', await pg.$$eval('.cd .bd', bs => bs.every(b => (b as HTMLElement).offsetHeight > 0)), 'a card body is still hidden')
const overflow = await pg.evaluate(() => {
  const wide = document.documentElement.scrollWidth > document.documentElement.clientWidth
  const culprits = [...document.querySelectorAll('body *')]
    .filter(e => !e.closest('pre') && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
    .slice(0, 3).map(e => (typeof e.className === 'string' && e.className) || e.tagName)
  return { wide, culprits }
})
ok('nothing scrolls sideways at 390px', !overflow.wide && overflow.culprits.length === 0, JSON.stringify(overflow))
ok('no console errors', errors.length === 0, errors.join(' | '))

await browser.close()
process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0)
