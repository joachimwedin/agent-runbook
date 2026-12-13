import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generatedFiles, ROOT } from './generated.ts'

for (const [path, text] of Object.entries(await generatedFiles())) {
  writeFileSync(join(ROOT, path), text)
  console.log(`wrote ${path}`)
}
