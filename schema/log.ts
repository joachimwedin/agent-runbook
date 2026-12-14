// Generated from log.schema.json by `npm run generate`. Edit the schema, not this file.

/**
 * One line of a runbook's history, `<name>.log.jsonl` beside `<name>.json`: one action an agent took on one step. Lines are only ever added.
 */
export interface LogEvent {
  /**
   * When it happened, as an ISO time with its time zone, e.g. "2026-12-14T09:23:00Z".
   */
  at: string
  /**
   * The step's id in the runbook, e.g. "2.3".
   */
  step: string
  /**
   * What kind of action: did something, it failed, recovered from a failure, checked a result, or a note.
   */
  event: 'did' | 'failed' | 'recovered' | 'checked' | 'note'
  /**
   * What happened, in a few plain words, with the evidence: a status code, a count, a file list. Same inline formatting and links as step text. Never a secret.
   */
  note: string
  /**
   * The id of the agent session that took the action.
   */
  session: string
  /**
   * Long output, as a file name in the `<name>.out/` folder beside the runbook: `<step>-<hhmm>-<event>.txt`, with `-2`, `-3` and so on before `.txt` when that name is taken.
   */
  out?: string
}
