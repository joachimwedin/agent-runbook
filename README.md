# agent-runbook

Runbooks are plans written as checklists: numbered sections of steps, each marked for a Human or an Agent, with what to do, what to expect and what to do if it fails. This repo holds the app that shows them and the Claude Code skill that writes them.

- **The app** lists every runbook in one folder at `http://localhost:2665`. Ticking a step saves it to the runbook's JSON file, and a runbook written into the folder appears without a reload. Pressing ⌘C (Ctrl+C) over a step with nothing selected copies its name, e.g. `react-repo-setup.json › 4.2 authentication.json › 1.1 Create the OIDC app`, to hand to an agent. It works in any browser.
- **The server** serves the app and reads and writes the folder. It listens on `127.0.0.1:2665` only and runs at login as a macOS LaunchAgent or a systemd user service.
- **The `create` skill** turns a plan into a runbook file and checks it.
- **The `run` skill** runs a runbook: it does the Agent steps, hands the Human steps to you, ticks each step whose Expect is met and records what it did in a history beside the runbook (`<name>.log.jsonl`, long output in `<name>.out/`). Each step's card shows its history.

The file format is defined in [`schema/runbook.schema.json`](schema/runbook.schema.json), and a history line in [`schema/log.schema.json`](schema/log.schema.json); [`fixtures/runbooks/`](fixtures/runbooks/) has four examples.

## Run it

Needs Node 22.18 or newer.

```sh
npm ci
npm run build
RUNBOOKS_DIR=~/runbooks npm start
```

Then open `http://localhost:2665`. The server stops with a message if port 2665 is taken; it never moves to another port.

## Install the service

The service starts the server at login and restarts it if it fails. Build first, then install with the folder to serve:

```sh
npm ci
npm run build
RUNBOOKS_DIR=~/runbooks npm run install-service
```

On macOS this writes `~/Library/LaunchAgents/com.agent-runbook.plist`; on Linux, `~/.config/systemd/user/agent-runbook.service`. It starts the service and prints the commands to restart it (needed after `git pull` and `npm run build`) and to uninstall it. On macOS the log is `~/Library/Logs/agent-runbook.log`.

The project was called `runbook` before. If you installed its service, remove it before installing this one, or both claim port 2665: `launchctl bootout gui/$(id -u)/com.runbook && rm ~/Library/LaunchAgents/com.runbook.plist` on macOS, `systemctl --user disable --now runbook.service && rm ~/.config/systemd/user/runbook.service` on Linux.

## Install the plugin

The repo is a Claude Code plugin marketplace with one plugin, `agent-runbook`, which holds both skills. In Claude Code:

```
/plugin marketplace add <path to this repo>
/plugin install agent-runbook@agent-runbook
```

Then ask Claude to turn a plan into a runbook, or to run one.

## Connect agents over MCP

The server also answers the [Model Context Protocol](https://modelcontextprotocol.io) at `http://localhost:2665/mcp`, so an agent can work on runbooks without the folder or the plugin's scripts. Its tools:

| Tool | Does |
| --- | --- |
| `list_runbooks` | Every runbook with its steps done of all and its next step |
| `get_runbook` | One runbook with its history |
| `next_step` | The first unticked step, with its section and why |
| `log_event` | Records `did`, `failed`, `recovered`, `checked` or `note` on a step, with long output saved beside it |
| `tick_step` | Ticks a step, only when its latest event is `checked` |
| `create_runbook` | Saves a new runbook after the validator's checks, or lists the problems |

Each change is checked as the skills' scripts check it, and the app shows it without a reload. In Claude Code:

```
claude mcp add --transport http agent-runbook http://localhost:2665/mcp
```

From a Docker sandbox, use `http://host.docker.internal:2665/mcp`. There is no sign-in: anything that reaches the port can read and change the runbooks, so keep it on `127.0.0.1`.

## Check runbook files

```sh
npm run validate -- ~/runbooks
```

It checks every file in the folder against the schema and the writing rules, nested runbooks and each runbook's history included, and prints `ok:` when nothing is wrong.

## Licence

MIT
