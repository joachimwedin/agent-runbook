import { useEffect, useState, useSyncExternalStore } from 'react'
import { RootPage } from './RootPage.tsx'
import { RunbookPage } from './RunbookPage.tsx'
import type { RunbookStore } from './store.ts'

// Routes: #/ the root, #/<file>.json a runbook, #/<file>.json/<step id> a runbook scrolled to a step.
const readHash = () => {
  const route = location.hash.replace(/^#\/?/, '')
  try {
    return decodeURIComponent(route).split('/')
  } catch {
    return [route]
  }
}

export function App({ store }: { store: RunbookStore }) {
  const { folder, runbooks, error } = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [[file, focus], setRoute] = useState(readHash)
  const [query, setQuery] = useState('')
  const [showDone, setShowDone] = useState(false)

  useEffect(() => store.start(), [store])
  useEffect(() => {
    const onHash = () => setRoute(readHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  if (folder === null) return error ? <p className="w empty">{error}</p> : null
  return (
    <>
      {error && (
        <p className="w empty" role="alert">
          {error}
        </p>
      )}
      {file && runbooks[file] ? (
        // A new key per route mounts a fresh page, as each visit opens the runbook anew.
        <RunbookPage
          key={`${file}/${focus ?? ''}`}
          file={file}
          runbooks={runbooks}
          focus={focus}
          onSave={(f, rb) => void store.save(f, rb)}
        />
      ) : (
        <RootPage
          folder={folder}
          runbooks={runbooks}
          query={query}
          onQuery={setQuery}
          showDone={showDone}
          onShowDone={setShowDone}
        />
      )}
    </>
  )
}
