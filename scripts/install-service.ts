import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { serviceDefinition } from './service.ts'

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const platform = process.platform
if (platform !== 'darwin' && platform !== 'linux') fail(`install-service supports macOS and Linux, not ${platform}.`)
if (!process.features.typescript) fail(`Node ${process.version} can't run TypeScript files: install Node 22.18 or newer.`)
const dirSetting = process.env.RUNBOOKS_DIR
if (!dirSetting) fail('Set RUNBOOKS_DIR to the runbooks folder, e.g. RUNBOOKS_DIR=~/runbooks npm run install-service')
const runbooksDir = resolve(dirSetting!)
if (!statSync(runbooksDir, { throwIfNoEntry: false })?.isDirectory()) fail(`RUNBOOKS_DIR is not a folder: ${runbooksDir}`)

const repo = join(import.meta.dirname, '..')
const service = serviceDefinition({
  platform: platform as 'darwin' | 'linux',
  home: process.env.HOME || homedir(),
  node: process.execPath,
  repo,
  runbooksDir,
})

mkdirSync(dirname(service.path), { recursive: true })
writeFileSync(service.path, service.content)
console.log(`Wrote ${service.path}`)
if (!existsSync(join(repo, 'dist', 'index.html'))) console.log('The app is not built yet: run `npm run build`.')

if (process.argv.includes('--no-start')) console.log(`\nStart it:\n  ${service.commands.start}`)
else {
  try {
    execSync(service.commands.start, { stdio: 'inherit', shell: '/bin/sh' })
    console.log('\nStarted: open http://localhost:2665')
  } catch {
    console.log(`\nCould not start it. Start it by hand:\n  ${service.commands.start}`)
  }
}
console.log(`\nAfter git pull and npm run build, restart it:\n  ${service.commands.restart}`)
console.log(`\nUninstall:\n  ${service.commands.uninstall}`)
if (platform === 'linux') {
  console.log('\nUser services stop at logout; to keep it running without a login:\n  loginctl enable-linger $USER')
}
