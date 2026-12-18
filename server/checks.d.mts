// The types of checks.mjs, which `npm run generate` bundles from validator/checks.ts.
export interface CheckResult {
  problems: string[]
  warnings: string[]
}
export function checkRunbooks(books: Record<string, unknown>): CheckResult
export function stepIds(book: unknown): string[]
export function checkLine(text: string, runbook: string, steps: string[], outFolder: string, outFiles: string[]): string[]
export function outName(step: string, event: string, at: Date, taken: string[]): string
