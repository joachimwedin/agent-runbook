import type { LogEvent } from '../schema/log.ts'
import type { Runbook, Step } from '../schema/runbook.ts'

export type { LogEvent, Runbook, Step }
export type Runbooks = Record<string, Runbook>
// Each runbook's events, keyed by file name, oldest first.
export type Histories = Record<string, LogEvent[]>

export interface NumberedStep {
  step: Step
  // Position-based id, e.g. "2.3".
  id: string
  section: number
}

export interface Stats {
  total: number
  done: number
  agent: number
  human: number
  full: boolean
}

export type Status = 'todo' | 'prog' | 'done'

export interface Parent {
  file: string
  id: string
  title: string
}

export const stepsOf = (rb: Runbook): NumberedStep[] =>
  rb.sections.flatMap((g, i) => g.steps.map((step, j) => ({ step, id: `${i + 1}.${j + 1}`, section: i })))

export function parentOf(all: Runbooks, file: string): Parent | null {
  for (const [parent, rb] of Object.entries(all)) {
    for (const { step, id } of stepsOf(rb)) {
      if (step.w === 'runbook' && step.rb === file) return { file: parent, id, title: step.t }
    }
  }
  return null
}

// A step's full name, from the top runbook down: "top.json › 4.2 child.json › 1.1 Title". A loop of runbooks that nest
// each other stops before a file repeats.
export function stepName(all: Runbooks, file: string, id: string): string {
  const step = stepsOf(all[file]).find((s) => s.id === id)
  if (!step) throw new Error(`no step ${id} in ${file}`)
  let name = `${file} › ${id} ${step.step.t}`
  const seen = new Set([file])
  for (let p = parentOf(all, file); p && !seen.has(p.file); p = parentOf(all, p.file)) {
    name = `${p.file} › ${p.id} ${name}`
    seen.add(p.file)
  }
  return name
}

// A nested-runbook step is done when its runbook is finished; it is never stored in `done`.
export function isDone(all: Runbooks, rb: Runbook, { step, id }: NumberedStep, seen = new Set<Runbook>()): boolean {
  if (step.w !== 'runbook') return rb.done.includes(id)
  const child = all[step.rb]
  if (!child || seen.has(child)) return false
  return stepsOf(child).every((s) => isDone(all, child, s, new Set(seen).add(rb)))
}

export function countSteps(all: Runbooks, rb: Runbook, steps = stepsOf(rb)): Stats {
  const done = steps.filter((s) => isDone(all, rb, s)).length
  return {
    total: steps.length,
    done,
    agent: steps.filter((s) => s.step.w === 'agent').length,
    human: steps.filter((s) => s.step.w === 'human').length,
    full: done === steps.length,
  }
}

export const statusOf = (st: Stats): Status => (st.done === 0 ? 'todo' : st.full ? 'done' : 'prog')

export function openedAgo(opened: string | null, now = Date.now()): string {
  if (!opened) return 'Not opened yet'
  const m = Math.round((now - new Date(opened).getTime()) / 60000)
  if (m < 1) return 'Opened just now'
  if (m < 60) return `Opened ${m} min ago`
  if (m < 1440) return `Opened ${Math.round(m / 60)} h ago`
  if (m < 2880) return 'Opened yesterday'
  return `Opened ${Math.round(m / 1440)} days ago`
}
