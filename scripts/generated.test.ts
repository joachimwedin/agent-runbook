import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { generatedFiles, ROOT } from './generated.ts'

test('Given the schema and the validator When generating Then the committed files are up to date', async () => {
  // When
  const files = await generatedFiles()

  // Then
  for (const [path, text] of Object.entries(files)) {
    expect(readFileSync(join(ROOT, path), 'utf8'), `${path} is stale: run npm run generate`).toBe(text)
  }
})
