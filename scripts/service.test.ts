import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { serviceDefinition } from './service.ts'

const base = { home: '/home/ann', node: '/opt/node/bin/node', repo: '/home/ann/repos/runbook', runbooksDir: '/home/ann/runbooks' }

describe('Linux', () => {
  test('Given a runbooks folder When defining the service Then it is a systemd user unit that runs the server, with its restart command', () => {
    // When
    const service = serviceDefinition({ ...base, platform: 'linux' })

    // Then
    expect(service.path).toBe('/home/ann/.config/systemd/user/agent-runbook.service')
    expect(service.content).toContain('ExecStart="/opt/node/bin/node" "/home/ann/repos/runbook/server/main.ts"')
    expect(service.content).toContain('Environment="RUNBOOKS_DIR=/home/ann/runbooks"')
    expect(service.content).toContain('Restart=on-failure')
    expect(service.content).toContain('WantedBy=default.target')
    expect(service.commands.restart).toBe('systemctl --user restart agent-runbook.service')
  })

  test('Given a folder name with a percent sign and a quote When defining the service Then both are escaped', () => {
    // When
    const service = serviceDefinition({ ...base, platform: 'linux', runbooksDir: '/home/ann/100% "done"' })

    // Then
    expect(service.content).toContain('Environment="RUNBOOKS_DIR=/home/ann/100%% \\"done\\""')
  })
})

describe('macOS', () => {
  test('Given a runbooks folder When defining the service Then it is a LaunchAgent kept alive from login, with its restart command', () => {
    // When
    const service = serviceDefinition({ ...base, platform: 'darwin', home: '/Users/ann' })

    // Then
    expect(service.path).toBe('/Users/ann/Library/LaunchAgents/com.agent-runbook.plist')
    expect(service.content).toContain(
      '<key>ProgramArguments</key>\n  <array>\n    <string>/opt/node/bin/node</string>\n    <string>/home/ann/repos/runbook/server/main.ts</string>\n  </array>',
    )
    expect(service.content).toContain('<key>RUNBOOKS_DIR</key>\n    <string>/home/ann/runbooks</string>')
    expect(service.content).toContain('<key>RunAtLoad</key>\n  <true/>')
    expect(service.content).toContain('<key>KeepAlive</key>\n  <true/>')
    expect(service.commands.restart).toBe('launchctl kickstart -k gui/$(id -u)/com.agent-runbook')
    expect(service.commands.start).toBe(
      "launchctl bootout gui/$(id -u)/com.agent-runbook 2>/dev/null; sleep 2; launchctl bootstrap gui/$(id -u) /Users/ann/Library/LaunchAgents/com.agent-runbook.plist",
    )
  })

  test('Given a folder name with an ampersand When defining the service Then it is escaped for XML', () => {
    // When
    const service = serviceDefinition({ ...base, platform: 'darwin', runbooksDir: '/Users/ann/R&D <x>' })

    // Then
    expect(service.content).toContain('<string>/Users/ann/R&amp;D &lt;x&gt;</string>')
  })
})

describe('install-service', () => {
  test.runIf(process.platform === 'linux')(
    'Given RUNBOOKS_DIR and a fresh home When installing without starting Then it writes the unit and prints the restart and uninstall commands',
    () => {
      // Given
      const home = mkdtempSync(join(tmpdir(), 'runbook-home-'))
      const runbooksDir = mkdtempSync(join(tmpdir(), 'runbooks-'))

      // When
      const run = spawnSync(process.execPath, [join(import.meta.dirname, 'install-service.ts'), '--no-start'], {
        env: { ...process.env, HOME: home, RUNBOOKS_DIR: runbooksDir },
        encoding: 'utf8',
      })

      // Then
      expect(run.status, run.stderr).toBe(0)
      const unit = readFileSync(join(home, '.config/systemd/user/agent-runbook.service'), 'utf8')
      expect(unit).toContain(`ExecStart="${process.execPath}"`)
      expect(unit).toContain(`Environment="RUNBOOKS_DIR=${runbooksDir}"`)
      expect(run.stdout).toContain('systemctl --user restart agent-runbook.service')
      expect(run.stdout).toContain('systemctl --user disable --now agent-runbook.service')
    },
  )

  test('Given no RUNBOOKS_DIR When installing Then it exits 1 and says what to set', () => {
    // When
    const run = spawnSync(process.execPath, [join(import.meta.dirname, 'install-service.ts'), '--no-start'], {
      env: { ...process.env, HOME: mkdtempSync(join(tmpdir(), 'runbook-home-')), RUNBOOKS_DIR: '' },
      encoding: 'utf8',
    })

    // Then
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('RUNBOOKS_DIR')
  })
})
