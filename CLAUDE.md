# agent-runbook

The runbook app (React, Vite, TypeScript), its local server, the runbook validator, and the `create` and `run` skills as a Claude Code plugin. See `README.md` for what each part does.

## Commands

- `npm run typecheck`, `npm test` (Vitest), `npm run test:e2e` (Playwright): all three pass before a change is done.
- `npm run generate` after changing a schema in `schema/` or `validator/`: it rewrites `schema/runbook.ts` and `schema/log.ts` (the app's types), `skills/create/validate.mjs` (the bundled validator), `skills/run/log.mjs` (the run skill's bundled history writer) and `server/checks.mjs` (the checks the MCP endpoint uses; its types are hand-written in `server/checks.d.mts`). A unit test fails while any is stale.
- `npm run test:e2e` builds the app and starts the server on 2665 with a temporary copy of `fixtures/runbooks/`. It refuses to reuse a server already on 2665, since that one serves real runbooks: stop the service first.

## Conventions

- Code follows the `comment-guidelines` and `test-guidelines` skills: Given-When-Then test names with `// Given`, `// When`, `// Then` sections.
- The design is fixed. The source of truth is the Claude Design reference, `runbook-reference.html` in the owner's vault (`projects/runbook-page/artifacts/`). `src/index.css` is its stylesheet, and the components reproduce its markup and class names. Change neither without a new reference. Design changes the owner chose later go in `src/after-reference.css`. A pixel diff against the reference on `/react-repo-setup` and `/authentication` must stay under 1% with the section reasons (`.gy`) hidden, since the reference has none; `/` no longer matches, by design, since the child-runbook tree.
- `fixtures/runbooks/` is the reference's sample data, plus a reason (`y`) for each section. Tests and pixel diffs rely on it matching; don't edit it to make a check pass.
- `schema/runbook.schema.json` is the one definition of the file format, and `schema/log.schema.json` of a history line (`<name>.log.jsonl` beside the runbook, long output in `<name>.out/`). The app's types and the validator come from it; the validator adds the writing rules a schema can't express.
- The server has no dependencies and runs as TypeScript through Node's type stripping (Node 22.18+): erasable syntax only, imports end in `.ts` (or `.mjs` for the generated `server/checks.mjs`). `POST /mcp` (`server/mcp.ts`) is the MCP endpoint: JSON replies, no stream, no sign-in; its tools refuse rather than write anything the validator would reject.
- The port is 2665 and never moves: a taken port is a fatal error. `PORT` exists only for tests and the skill's browser check.
- `skills/create/check.ts` is run directly by Node (type stripping, like the server) with a `playwright-core` path from `PLAYWRIGHT`; it starts `server/main.ts` on a copy of a folder.
- The checkout is shared by the macOS host and a Linux sandbox. When a build fails over a missing platform package (`@rolldown/binding-…`, `@esbuild/…`), `node_modules` was installed on the other system: run `npm ci` again on this one.
