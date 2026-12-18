---
name: run
description: Run a runbook from the runbook app at localhost:2665 — work through its unticked steps in order, do the Agent steps, hand Human steps to the user, tick each step whose Expect is met, and record every action in the runbook's history. Use when the user asks to run, follow or continue a runbook.
---

Run a runbook: work through its unticked steps in order, act on each, tick it when its Expect is met, and leave a history of what you did that the owner reads later in the step's card. The runbook is the approval: run Agent steps without asking. Leave the steps' text exactly as written; the history is where your account goes.

The folder is the one the user's instructions name for runbooks. If they name none, ask the user for the folder's path before running anything.

**With the app's MCP tools.** When the `agent-runbook` MCP server's tools are available, use them instead of the files and scripts, even when you can also see the folder: `get_runbook` to read a runbook with its history, `next_step` for the step to take, `log_event` to record an event (pass your session id; long output goes in `output`), and `tick_step` to tick. The server applies the same checks as the scripts and refuses a tick whose step's latest event isn't `checked`. Everything else below applies unchanged; skip step 3, since the server checks each change as it writes it.

1. **Find the runbook.** The user names it by title, file name or its page, `http://localhost:2665/<name>`; the file is `<folder>/<name>.json`. When the name is unclear, list the titles in the folder and ask. Read the whole file, and its history `<name>.log.jsonl` when one exists: earlier runs show what was already tried.
2. **Work through the steps.** Step ids are positions, `<section>.<step>` counted from 1, e.g. `2.3`. Take every step whose id is not in `done`, in order, by the rules under [Steps](#steps). Record every action as you take it (see [History](#history)). Done when every step is ticked, or you have stopped at a step you can't finish.
3. **Check the files.** Run `node <this skill's folder>/../create/validate.mjs <folder>`. Done when it prints `ok:`, or you have put each problem it lists in your report. Don't fix them: the steps' text is the owner's, and `log.mjs` checks every history line before writing it, so a history problem means the file was changed by hand, and history lines are never edited or removed.
4. **Report.** In the [message](#messages) shape, tell the user which steps you did, which they did, each failure and how it was recovered, and where you stopped and why, if you did. Link the runbook's page, `http://localhost:2665/<name>`, where each step's history shows in its card.

## Steps

- **Agent step:** run its commands (`c`) and do what Do says, then check Expect.
- **Agent step you can't run here**, because it needs the owner's machine, login or a tool you lack: record a `note` with the reason, then handle it as a Human step.
- **Human step:** hand it to the user in a [message](#messages) and wait for them. Then check the result yourself where you can, and record a `checked` event with the evidence. When you can't check it from here, record a `note` saying what was left unchecked and why. The user's reply itself stays out of the history.
- **Runbook step** (`w` is `runbook`): run the runbook its `rb` names by these same rules, with its own history beside it, then come back to the next step. Its step ticks itself when that runbook is finished.
- **Failure:** when an action fails or Expect isn't met, record `failed` with the evidence, then follow the step's If not. When the fix works, record `recovered` and check Expect again. When it fails too, record `failed`, stop, and report the step, the evidence and what you tried.
- **Tick** a step only when its Expect is met: record `checked` with the evidence that shows it, then add the step's id to the runbook's `done` list. Change nothing else in the file; re-read it just before, since the owner may tick steps in the app meanwhile.

## Messages

Every message you send while running has the same shape, so the user always finds things in the same place. Send one when a step needs the user, when you stop on a failure, and when the run ends; Agent steps that go well appear only in the next message's report.

````markdown
---

**Since last time**
✓ **2.8** Check the sandbox reaches only the new repo: `schematicx/schematicx` answered, and the old repo gave 404.
✗ **3.1** Push the first commit: rejected, branch is behind. Pulled, as If not says.

`████░░░░░░░░░░░░░░░░░░░░░░` **13 of 89** · section 3: 1 of 7

---

## ▶ 3.1 · Push the first commit with an MIT licence · *yours*

**Why here:** Section 3, Repo basics. Conventions shape everything the factory writes, so they're agreed before it writes any.

**Do**
In the `schematicx-factory` shell, commit an MIT `LICENSE` and push it to `main`.

**Run**
```
git push -u origin main
```

**Expect**
GitHub shows one commit, labelled MIT.

**If not**
A 403 means the app lacks **Contents: write**.

---

**Reply "done", or paste the output.**
````

- **Since last time:** one line per step finished, failed or recovered since your last message: `✓` checked, `✗` failed, `↻` recovered, then the bold id, the title, and the evidence in a few words. Left out in the first message of a run.
- **Progress:** a bar of 26 cells, filled in proportion to ticked steps, then the count of all steps and where the run is in the current section.
- **The step card:** a level-2 heading with `▶`, the id, the title, and *yours* or *agent*. Then **Why here:** with the section's number, name and reason (`y`) on one line. Then the labels **Do**, **Run**, **Expect** and **If not**, each on its own line with its text under it: Do and Expect in your own words from the step, Run as one code block of the step's commands with placeholders filled in where you know the value, If not from the step. Leave out **Run** when the step has no commands. Link services and pages as the step does.
- **The last line** says what you need, in bold: `**Reply "done", or paste the output.**` for a Human step, or what you need decided when you stopped.
- **Plain markdown only:** horizontal rules between the parts, no tables and no block quotes; they render heavily in a terminal.
- **When the run ends or stops,** the report and progress come first, then step 4's report in place of the card.

## History

Each runbook's history is `<name>.log.jsonl` beside it, one event per line, and long output goes in `<name>.out/`. Lines are only ever added. Record each event with this skill's script, which checks it and appends it:

```sh
node <this skill's folder>/log.mjs <folder>/<name>.json <step> <event> '<note>'
<command> 2>&1 | node <this skill's folder>/log.mjs <folder>/<name>.json <step> <event> '<note>' --out
```

The script takes the session id from `CLAUDE_CODE_SESSION_ID`; when it asks for one, pass `--session <your session id>`. Wrap the note in single quotes, so the shell leaves its backticks alone. It prints the line it wrote, or what is wrong with the event.

| Event | Record it when you |
| --- | --- |
| `did` | ran a command or made a change |
| `failed` | saw an action fail or Expect go unmet |
| `recovered` | got past a failure, by the If not or another fix |
| `checked` | checked a result: Expect, or a Human step's outcome |
| `note` | learned something a later reader needs: why a step went to the user, a leftover to clean up, a choice the step left to you |

Write each event for the owner reading the card weeks later:

- **Note:** a few plain words with the evidence: `HTTP 200 from /health`, `3 files in dist/`, `exit 1: EACCES on /usr/local`. Same inline formatting as step text: backticks, `**bold**`, `[text](https://…)` and `[text](<runbook name>/<step id>)` links.
- **Evidence that proves without revealing:** a status code, a count, a file list, a checksum, the first characters of an id (`ghp_4f…`).
- **Output** longer than a line or two goes through `--out`, piped in, with the note saying what it shows.
- **Secrets stay out:** a token, key, password or cookie never goes in a note or an output file. Mask such values in output before piping it (`sed -E 's/(token=)[^ ]+/\1…/'`), or leave that output out.

## Files

This skill lives in the `agent-runbook` repo, two levels up, beside the `create` skill. `log.mjs` is generated from the repo's `validator/` and `schema/log.schema.json`, the format of a history line, by `npm run generate`: change those, not the bundle.
