// Generated from runbook.schema.json by `npm run generate`. Edit the schema, not this file.

export type Step = WorkStep | RunbookStep

/**
 * One runbook file: a plan as numbered sections of steps a Human or an Agent ticks off. Step ids (2.3) come from position and are never stored.
 */
export interface Runbook {
  /**
   * Page title; names the outcome, e.g. "React repo setup".
   */
  title: string
  /**
   * One short line under the title: project and scope. Empty in a nested runbook.
   */
  subtitle?: string
  /**
   * Two or three sentences on what the runbook achieves and what exists at the end.
   */
  summary: string
  /**
   * The sections, in order.
   *
   * @minItems 1
   */
  sections: Section[]
  /**
   * Ids of finished steps, e.g. ["1.1", "2.3"]. Never holds a runbook step.
   */
  done: string[]
  /**
   * When the runbook was last opened, as an ISO date, or null.
   */
  opened: string | null
}
export interface Section {
  /**
   * Section name, a short noun of 1-3 words.
   */
  n: string
  /**
   * One-line section summary for the index, under 50 characters, naming the outcome.
   */
  s: string
  /**
   * Why: one sentence on why the section exists and why it comes at this point; not a restatement of s. Shown under the section heading, with the same inline formatting and links as step text.
   */
  y: string
  /**
   * The section's steps in order, 1-8 of them.
   *
   * @minItems 1
   * @maxItems 8
   */
  steps: Step[]
}
/**
 * A step a Human or an Agent does.
 */
export interface WorkStep {
  /**
   * Step title, imperative, under 50 characters.
   */
  t: string
  /**
   * Who does the step.
   */
  w: 'agent' | 'human'
  /**
   * One or two sentences on what to do.
   */
  do: string
  /**
   * Commands. A string is one command; an array is several lines in one box, copied together.
   */
  c?: string | string[]
  /**
   * Expect: observable success.
   */
  ex: string
  /**
   * If not: the most likely failure and its fix.
   */
  no: string
}
/**
 * A step that is another runbook. It is done exactly when that runbook is finished.
 */
export interface RunbookStep {
  /**
   * Step title, imperative, under 50 characters.
   */
  t: string
  w: 'runbook'
  /**
   * What the nested runbook achieves; names it in bold.
   */
  do: string
  /**
   * File name of the nested runbook, e.g. "authentication.json".
   */
  rb: string
}
