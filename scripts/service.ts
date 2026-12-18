import { join } from 'node:path'

export interface ServiceOptions {
  platform: 'darwin' | 'linux'
  home: string
  // Absolute path of the node binary; a login service has no PATH to find it on.
  node: string
  repo: string
  runbooksDir: string
}

export interface ServiceDefinition {
  path: string
  content: string
  commands: { start: string; restart: string; uninstall: string }
}

const LABEL = 'com.agent-runbook'
const UNIT = 'agent-runbook.service'

// The login service that keeps the runbook server running: a LaunchAgent on macOS, a systemd user unit on Linux.
export function serviceDefinition(options: ServiceOptions): ServiceDefinition {
  return options.platform === 'darwin' ? launchAgent(options) : systemdUnit(options)
}

function launchAgent({ home, node, repo, runbooksDir }: ServiceOptions): ServiceDefinition {
  const path = join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`)
  const log = join(home, 'Library', 'Logs', 'agent-runbook.log')
  const s = (value: string) => `<string>${xml(value)}</string>`
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  ${s(LABEL)}
  <key>ProgramArguments</key>
  <array>
    ${s(node)}
    ${s(join(repo, 'server', 'main.ts'))}
  </array>
  <key>WorkingDirectory</key>
  ${s(repo)}
  <key>EnvironmentVariables</key>
  <dict>
    <key>RUNBOOKS_DIR</key>
    ${s(runbooksDir)}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  ${s(log)}
  <key>StandardErrorPath</key>
  ${s(log)}
</dict>
</plist>
`
  const domain = 'gui/$(id -u)'
  return {
    path,
    content,
    commands: {
      // bootout returns before launchd has let go of the label, and a bootstrap straight after fails with error 5.
      start: `launchctl bootout ${domain}/${LABEL} 2>/dev/null; sleep 2; launchctl bootstrap ${domain} ${shell(path)}`,
      restart: `launchctl kickstart -k ${domain}/${LABEL}`,
      uninstall: `launchctl bootout ${domain}/${LABEL} && rm ${shell(path)}`,
    },
  }
}

function systemdUnit({ home, node, repo, runbooksDir }: ServiceOptions): ServiceDefinition {
  const path = join(home, '.config', 'systemd', 'user', UNIT)
  const content = `[Unit]
Description=Runbook server on localhost:2665

[Service]
ExecStart=${unitQuote(node)} ${unitQuote(join(repo, 'server', 'main.ts'))}
WorkingDirectory=${unitQuote(repo)}
Environment=${unitQuote(`RUNBOOKS_DIR=${runbooksDir}`)}
Restart=on-failure

[Install]
WantedBy=default.target
`
  return {
    path,
    content,
    commands: {
      start: `systemctl --user daemon-reload && systemctl --user enable --now ${UNIT}`,
      restart: `systemctl --user restart ${UNIT}`,
      uninstall: `systemctl --user disable --now ${UNIT} && rm ${shell(path)} && systemctl --user daemon-reload`,
    },
  }
}

const xml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// systemd expands % specifiers everywhere and backslash escapes inside quotes.
const unitQuote = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`

const shell = (value: string) => (/^[\w./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`)
