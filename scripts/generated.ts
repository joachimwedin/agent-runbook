import { build } from 'esbuild'
import { compile } from 'json-schema-to-typescript'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const ROOT = join(import.meta.dirname, '..')

// The files built from the schema and the validator, keyed by path from the repo root.
export async function generatedFiles(): Promise<Record<string, string>> {
  const schema = JSON.parse(readFileSync(join(ROOT, 'schema', 'runbook.schema.json'), 'utf8'))
  const types = await compile(schema, 'Runbook', {
    bannerComment: '// Generated from runbook.schema.json by `npm run generate`. Edit the schema, not this file.',
    additionalProperties: false,
    ignoreMinAndMaxItems: true,
    style: { semi: false, singleQuote: true, printWidth: 120 },
  })
  const bundle = await build({
    entryPoints: [join(ROOT, 'validator', 'cli.ts')],
    absWorkingDir: ROOT,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify: true,
    write: false,
    banner: { js: '// Generated from validator/ by `npm run generate`: the validator with its schema, no dependencies.' },
  })
  return {
    'schema/runbook.ts': types,
    'skills/runbook/validate.mjs': bundle.outputFiles[0].text,
  }
}
