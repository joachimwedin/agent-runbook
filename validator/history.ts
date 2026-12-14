import { Ajv, type ErrorObject } from 'ajv'
import type { LogEvent } from '../schema/log.ts'
import schema from '../schema/log.schema.json' with { type: 'json' }
import { stepIds } from './validate.ts'

const validateLine = new Ajv({ allErrors: true }).compile<LogEvent>(schema)

const LOG = /^(.+)\.log\.jsonl$/
const OUT = /^(.+)\.out$/

const PATTERNS: Record<string, string> = {
  at: 'must be an ISO time with its time zone, e.g. 2026-12-14T09:23:00Z',
  step: 'must be a step id such as 2.3',
  note: 'must be non-empty text',
  session: 'must be non-empty text',
  out: 'must be a file name like 2.3-0923-failed.txt',
}

// Checks every log and output folder of one folder against its runbooks: logs hold text, outs their file names.
export function checkHistory(books: Record<string, unknown>, logs: Record<string, string>, outs: Record<string, string[]>): string[] {
  const problems: string[] = []
  for (const folder of Object.keys(outs).sort()) {
    const runbook = `${folder.match(OUT)?.[1]}.json`
    if (!(runbook in books)) problems.push(`${folder}: no runbook ${runbook} beside it`)
  }
  for (const file of Object.keys(logs).sort()) {
    const name = file.match(LOG)?.[1]
    if (!name || !(`${name}.json` in books)) {
      problems.push(`${file}: no runbook ${name}.json beside it`)
      continue
    }
    const steps = stepIds(books[`${name}.json`])
    const outFiles = outs[`${name}.out`] ?? []
    const lines = logs[file].split('\n')
    if (lines.at(-1) === '') lines.pop()
    lines.forEach((text, i) => {
      const at = `${file} line ${i + 1}`
      for (const problem of checkLine(text, `${name}.json`, steps, `${name}.out`, outFiles)) problems.push(`${at}: ${problem}`)
    })
  }
  return problems
}

// The problems of one log line of `runbook`, whose step ids are `steps` and whose output folder holds `outFiles`.
export function checkLine(text: string, runbook: string, steps: string[], outFolder: string, outFiles: string[]): string[] {
  if (text.trim() === '') return ['empty; write one event per line']
  let event: unknown
  try {
    event = JSON.parse(text)
  } catch {
    return ['not JSON']
  }
  if (!validateLine(event)) return [...new Set(validateLine.errors!.map(describe))]
  const problems: string[] = []
  if (!steps.includes(event.step)) problems.push(`${runbook} has no step ${event.step}`)
  if (event.out !== undefined && !outFiles.includes(event.out)) {
    problems.push(`out file ${outFolder}/${event.out} does not exist`)
  }
  return problems
}

function describe(error: ErrorObject): string {
  if (error.instancePath === '') {
    if (error.keyword === 'required') return `${error.params.missingProperty}: missing`
    if (error.keyword === 'additionalProperties') return `unknown keys: ${error.params.additionalProperty}`
    return 'must be one object with at, step, event, note and session'
  }
  const key = error.instancePath.slice(1)
  if (error.keyword === 'enum') return `${key}: must be one of ${error.params.allowedValues.join(', ')}`
  if (error.keyword === 'type') return `${key}: must be a string`
  return `${key}: ${PATTERNS[key] ?? error.message}`
}

// The name of a new output file: `<step>-<hhmm>-<event>.txt` in UTC, numbered from -2 when that name is taken.
export function outName(step: string, event: string, at: Date, taken: string[]): string {
  const hhmm = at.toISOString().slice(11, 16).replace(':', '')
  const base = `${step}-${hhmm}-${event}`
  let name = `${base}.txt`
  for (let n = 2; taken.includes(name); n++) name = `${base}-${n}.txt`
  return name
}
