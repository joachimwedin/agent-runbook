import { build } from 'esbuild'
import { compile } from 'json-schema-to-typescript'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const ROOT = join(import.meta.dirname, '..')

const types = (file: string, name: string) =>
  compile(JSON.parse(readFileSync(join(ROOT, 'schema', file), 'utf8')), name, {
    bannerComment: `// Generated from ${file} by \`npm run generate\`. Edit the schema, not this file.`,
    additionalProperties: false,
    ignoreMinAndMaxItems: true,
    style: { semi: false, singleQuote: true, printWidth: 120 },
  })

async function bundle(entry: string, banner: string): Promise<string> {
  const result = await build({
    entryPoints: [join(ROOT, entry)],
    absWorkingDir: ROOT,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify: true,
    write: false,
    banner: { js: banner },
  })
  return result.outputFiles[0].text
}

// The files built from the schemas and the validator, keyed by path from the repo root.
export async function generatedFiles(): Promise<Record<string, string>> {
  return {
    'schema/runbook.ts': await types('runbook.schema.json', 'Runbook'),
    'schema/log.ts': await types('log.schema.json', 'LogEvent'),
    'skills/create/validate.mjs': await bundle(
      'validator/cli.ts',
      '// Generated from validator/ by `npm run generate`: the validator with its schema, no dependencies.',
    ),
    'server/checks.mjs': await bundle(
      'validator/checks.ts',
      '// Generated from validator/ by `npm run generate`: the checks the MCP endpoint uses, with their schemas, no dependencies.',
    ),
    'skills/run/log.mjs': await bundle(
      'validator/log-cli.ts',
      '// Generated from validator/ by `npm run generate`: appends one checked event to a runbook\'s history.',
    ),
  }
}
