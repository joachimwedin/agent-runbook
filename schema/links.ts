export interface RunbookLink {
  // The linked runbook's file name, e.g. "authentication.json".
  file: string
  // A step id, e.g. "2.3", when the link points at one step.
  id?: string
}

// A name never starts with a dot and holds no colon, so a URL scheme or a hidden file is never taken for a runbook.
const RUNBOOK_LINK = /^([^/\\:.][^/\\:]*)(?:\/([^/\\]+))?$/

// Reads a Markdown link target in step text as a link to another runbook: `<name>` or `<name>/<step id>`,
// where name is the runbook's file name without `.json`. Returns null for any other target.
export function parseRunbookLink(target: string): RunbookLink | null {
  const match = target.match(RUNBOOK_LINK)
  if (!match) return null
  return match[2] === undefined ? { file: `${match[1]}.json` } : { file: `${match[1]}.json`, id: match[2] }
}
