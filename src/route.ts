// Paths: `/` the root, `/<name>` the runbook in `<name>.json`, `/<name>/<step id>` that runbook scrolled to a step.
export interface Route {
  file?: string
  focus?: string
}

export function runbookPath(file: string, id?: string): string {
  const path = '/' + encodeURIComponent(file.replace(/\.json$/, ''))
  return id === undefined ? path : `${path}/${encodeURIComponent(id)}`
}

export function routeOf(pathname: string): Route {
  const [name, focus] = pathname.split('/').slice(1).map(decode)
  return name ? { file: `${name}.json`, focus: focus || undefined } : {}
}

// Hash links from before the app had its own server: `#/`, `#/<file>.json` and `#/<file>.json/<step id>`.
export function pathOfOldHash(hash: string): string | null {
  const match = decode(hash).match(/^#\/(?:([^/]+\.json)(?:\/([^/]+))?)?$/)
  if (!match) return null
  return match[1] ? runbookPath(match[1], match[2]) : '/'
}

// Changes the address without a reload; the app follows it as it follows the browser's back and forward.
export function navigate(path: string) {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
