---
name: create
description: Turn a plan into a runbook — a JSON checklist of numbered sections with Human/Agent step cards (Do, Expect, If not), shown with every other runbook in the runbook app at localhost:2665, where a person ticks them off. Use when the user wants a plan as a runbook or checklist.
---

Turn a plan into a runbook: one JSON file where every step is a card a person can tick off, marked as done by a Human or an Agent. Runbooks live together in one folder; the runbook app, an always-on local server at `http://localhost:2665`, lists them, saves every tick back to the files and shows new runbooks without a reload. The design is finished; you write only the content.

The folder is the one the user's instructions name for runbooks. If they name none, ask the user for the folder's path before writing anything.

1. **Read the plan.** Use the path the user gave. Read all of it: phases, steps, commands, decisions and open questions.
2. **Write the runbook file.** Write the plan's steps in the format below, following every writing rule. Save it in the folder as the title in kebab case plus `.json`, e.g. `react-repo-setup.json`. When that file already exists, it may hold someone's progress: ask the user before replacing it.
3. **Validate.** Run `node <this skill's folder>/validate.mjs <folder>`. It checks every runbook in the folder, nested links included, and lists each problem by file. Fix the JSON and run it again. Read each `warning:` line and fix it unless the plan really calls for it. Done when it prints `ok:`.
4. **Check in a browser.** Run `PLAYWRIGHT=<path to playwright-core> node <this skill's folder>/check.ts <folder>`. Look for `playwright-core` in a nearby `node_modules`. It serves a private copy of the folder with the app's server on a free port, so the real files are never touched: the root list, folder path and search, the runbook's index and counts, ticking a section and the file on disk, any nested runbook, reload, and 390px. Done when no line says `FAIL`. It needs the app built: when it says so, run `npm run build` in the folder it names. Without playwright-core or a build, tell the user it was not run and give them those checks to do by hand.
5. **Hand over.** Give the file path, the number of sections and steps, and the Agent/Human split. Tell the user to open `http://localhost:2665/<name>`, the runbook's own page, where `<name>` is its file name without `.json`; `http://localhost:2665` lists every runbook under the folder the app's service was installed with. When you wrote to another folder, say so. List every `human` step with the reason an agent can't do it. List every placeholder you used (such as `<repo-name>`) and every step you added that the plan does not state (a sign-in, a decision), so the user can confirm them. List candidates for nesting (see Nesting), or say there are none. Tell the user that the `agent-runbook:run` skill can run it: it does the Agent steps, hands over the Human ones and records a history of each step in the runbook's cards.

## Format

One JSON object per file. Never write ids, numbers or HTML: the app numbers sections and steps itself (2.3) and escapes all text.

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | string | Page title; names the outcome, e.g. "React repo setup". |
| `subtitle` | string | One short line under the title: project and scope, e.g. "lumen-web · Vite, React and TypeScript, from an empty folder to production". `""` in a nested runbook. |
| `summary` | string | Two or three sentences on what the runbook builds and what exists at the end (a live URL, a green pipeline). |
| `sections` | array | The sections, in order. |
| `n` | string | Section name, a short noun of 1–3 words. |
| `s` | string | Section summary for the index, under 50 characters: the section's outcome, e.g. "A Vite + React app running locally." Plain text: no backticks. |
| `y` | string | Why: one sentence, shown under the section heading, on why the section exists and why it comes at that point, e.g. "Every later section builds on a running app, so get one working before adding tooling." |
| `steps` | array | The section's steps in order, 1–8 of them. |
| `t` | string | Step title, imperative, under 50 characters. |
| `w` | `"agent"`, `"human"` or `"runbook"` | Who does the step, or `runbook` for a step that is another runbook. |
| `do` | string | One or two sentences on what to do. |
| `c` | string or array of strings | Optional, agent and human steps only. Commands: a string is one command; an array is several lines in one box, copied together. |
| `ex` | string | Agent and human steps: what success looks like. |
| `no` | string | Agent and human steps: the most likely failure and its fix. |
| `rb` | string | Runbook steps only: the nested runbook's file name, e.g. `"authentication.json"`. |
| `done` | array of strings | Ids of finished steps. Write `[]`; the app fills it. |
| `opened` | ISO date or null | When the runbook was last opened. Write `null`; the app sets it. |

Text in backticks shows as inline code, `**bold**` shows bold and `[text](url)` shows as a link that opens in a new tab, in `y`, `do`, `ex` and `no` only; the URL must start with `https://` or `http://`. In the same fields, `[text](<name>)` and `[text](<name>/<id>)` link to another runbook in the folder, or to one of its steps, where `<name>` is its file name without `.json` and `<id>` a step id such as `2.3`; they open in the same tab. Steps start closed, showing only their title; a finished section stays open with its heading marked Complete.

```json
{"title": "React repo setup",
 "subtitle": "lumen-web · Vite, React and TypeScript, from an empty folder to production",
 "summary": "Create lumen-web from scratch and deploy it. You finish with a live URL and a green CI pipeline.",
 "sections": [{"n": "Scaffold", "s": "A Vite + React app running locally.",
   "y": "Every later section builds on a running app, so get one working before adding tooling.", "steps": [
   {"t": "Install dependencies", "w": "agent", "do": "Install packages and create the lockfile.",
    "c": ["cd lumen-web", "pnpm install"], "ex": "`pnpm-lock.yaml` exists and the install ends without `ERR_`.",
    "no": "Delete `node_modules` and run `pnpm install --force`."}]}],
 "done": [], "opened": null}
```

`fixtures/runbooks/`, two levels above this skill's folder, is a full example folder, with one nested runbook.

## Nesting

Write one runbook per plan. Nest only when the user asks for it.

A nested runbook is its own file, written by the same rules. In the parent, one step with `"w": "runbook"` and `rb` set to its file name stands for it; its `do` says what the nested runbook achieves. A runbook has at most one parent. The step ticks itself when the nested runbook is finished.

In the hand-over, name candidates the user may want nested: a run of steps the plan repeats, or a run an agent could take on whole in one hand-off.

## Writing rules

- Sections follow the plan's phases. Split a phase with more than 8 steps.
- Independent steps go first. A step is independent when it needs no earlier step and no later step needs it. When at least 3 steps are independent, put them in a first section named `Independent`, with a summary saying they can be done in any order; with fewer, leave them in their normal sections.
- The title names the outcome ("React repo setup"). The summary says what the runbook builds and what exists at the end, never a count of steps.
- Section summaries name the outcome, not the tasks: "A Vite + React app running locally.", not "Generate the app and install dependencies".
- Every section gets a reason in one sentence: why it exists and why it comes at that point. It gives the purpose, not a restatement of the outcome: "Every later section builds on a running app, so get one working before adding tooling.", not "Get a Vite + React app running locally."
- One step is one action with one check. Two outcomes to verify make two steps.
- Titles are imperative and specific: "Add the CI workflow", not "CI".
- Each step stands alone: someone who has read only this page can act on it. Name files by their path, explain any term from the plan or its discussion where it first appears, and when a step's reason isn't obvious, give it in one clause ("a small first test of X before Y").
- Aim for high autonomy: every step is `agent` unless an agent can't do it. A step is `human` only when it needs:
  - the person's own login or rights the agent doesn't hold (an org owner action, a host machine outside the agent's reach, a mailbox);
  - money, or accepting terms on the person's behalf;
  - a decision that is the person's to make.
- An agent prepares every human decision: put an agent step first that drafts the options with a recommendation, so the human step is to approve or pick. That approval replaces a review afterwards.
- Checks are agent steps: an agent opens pages with a browser tool, compares screenshots and reads dashboards through their APIs.
- Keep each human step as small as possible: split the part only a person can do from the rest, and give the rest to an agent.
- Do: one or two sentences, with files and settings in backticks.
- When a step mentions another service, or a specific part of one (a settings page, a dashboard, a docs page, a sign-up form), link to it with the most specific stable URL: `[create the repo](https://github.com/new)`. Use the service's own URL, never a guessed deep link; if unsure of the exact page, link the closest page you're sure of. A page an earlier step creates (a new app's settings, a new repo's pages) gets a link too: to its own URL when the name is known, otherwise to the list it will appear in. Every service or page a step names gets a link; none is left as words alone.
- Name another service's button, tab or section only by its label as you know it to be today; services rename them. When unsure, describe what to look for ("the section for the app's keys") and link the page.
- Commands: exact, copy-pasteable, in run order, one per array entry. When the plan gives no value, use an obvious placeholder like `<repo-name>` and say so in Do. Leave `c` out when nothing runs.
- Expect: something the person can observe: output text, a file, a green check, a page that loads.
- If not: the single most likely failure and its fix, or who to ask.
- Plain English, short sentences, no emoji.
- Stay within the plan: every step comes from something it states or implies. Add a missing prerequisite (an account, a decision) as a step, `human` only by the rules above.

## Files

This skill lives in the `agent-runbook` repo, two levels up, with the app and its server, beside the `run` skill. `validate.mjs` is generated from the repo's `validator/` and `schema/runbook.schema.json` by `npm run generate`: change those, not the bundle. `check.ts` starts the repo's `server/main.ts` and reads the built app from `dist/`.
