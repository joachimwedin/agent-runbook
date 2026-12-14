import { useEffect, useState, useSyncExternalStore } from 'react'
import { RootPage } from './RootPage.tsx'
import { RunbookPage } from './RunbookPage.tsx'
import { routeOf } from './route.ts'
import type { RunbookStore } from './store.ts'

const readRoute = () => routeOf(location.pathname)

export function App({ store }: { store: RunbookStore }) {
  const { folder, runbooks, history, error } = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [{ file, focus }, setRoute] = useState(readRoute)
  const [query, setQuery] = useState('')
  const [showDone, setShowDone] = useState(false)

  useEffect(() => store.start(), [store])
  useEffect(() => {
    const onPop = () => setRoute(readRoute())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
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
          history={history[file] ?? []}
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
