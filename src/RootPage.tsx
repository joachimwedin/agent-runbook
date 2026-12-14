import { useEffect, useRef } from 'react'
import { AgentIcon, ChevronIcon, FolderIcon, HumanIcon, RunbookIcon, SearchIcon } from './icons.tsx'
import { Link } from './Link.tsx'
import { runbookPath } from './route.ts'
import type { Folder } from './store.ts'
import { countSteps, openedAgo, parentOf, statusOf, type Runbooks, type Stats, type Status } from './model.ts'

interface Props {
  folder: Folder
  runbooks: Runbooks
  query: string
  onQuery(query: string): void
  showDone: boolean
  onShowDone(show: boolean): void
}

interface Row {
  file: string
  title: string
  subline: string
  stats: Stats
  status: Status
}

export function RootPage({ folder, runbooks, query, onQuery, showDone, onShowDone }: Props) {
  const search = useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()

  useEffect(() => {
    document.title = 'Runbooks'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) {
        e.preventDefault()
        search.current?.focus()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const rows: Row[] = Object.entries(runbooks)
    .filter(([, rb]) => !q || rb.title.toLowerCase().includes(q))
    .sort(([, a], [, b]) => time(b.opened) - time(a.opened) || a.title.localeCompare(b.title))
    .map(([file, rb]) => {
      const stats = countSteps(runbooks, rb)
      const parent = parentOf(runbooks, file)
      const subline = parent ? `Inside ${runbooks[parent.file].title} · step ${parent.id}` : openedAgo(rb.opened)
      return { file, title: rb.title, subline, stats, status: statusOf(stats) }
    })
  const group = (status: Status) => rows.filter((r) => r.status === status)
  const finished = group('done')
  const open = showDone || q !== ''

  return (
    <>
      <header className="w top">
        <div className="th">
          <h1>Runbooks</h1>
          <span className="fw">
            <span className="fp" title={folder.path}>
              <FolderIcon />
              {folder.label}
            </span>
          </span>
        </div>
        <div className="rs">
          <SearchIcon />
          <input
            ref={search}
            id="q"
            type="search"
            placeholder="Search runbooks"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            autoComplete="off"
            aria-label="Search runbooks"
          />
          <kbd>/</kbd>
        </div>
      </header>
      <div className="w rl" id="rl">
        {rows.length === 0 ? (
          <p className="empty">No runbooks match “{query.trim()}”.</p>
        ) : (
          <>
            <Group title="In progress" rows={group('prog')} q={q} />
            <Group title="Not started" rows={group('todo')} q={q} />
            {finished.length > 0 && (
              <>
                <button type="button" className="fold" aria-expanded={open} onClick={() => onShowDone(!showDone)}>
                  <ChevronIcon />
                  <span>Finished</span>
                  <span className="ok">{finished.length}</span>
                  <span className="r">{open ? 'Hide' : 'Show'}</span>
                </button>
                {open && <RowList rows={finished} q={q} />}
              </>
            )}
          </>
        )}
      </div>
    </>
  )
}

function Group({ title, rows, q }: { title: string; rows: Row[]; q: string }) {
  if (rows.length === 0) return null
  return (
    <>
      <div className="rh">
        {title} <b>{rows.length}</b>
        <span></span>
      </div>
      <RowList rows={rows} q={q} />
    </>
  )
}

function RowList({ rows, q }: { rows: Row[]; q: string }) {
  return (
    <div className="rg">
      {rows.map((r) => (
        <Link key={r.file} to={runbookPath(r.file)} className={`rr ${r.status}`}>
          <span className="rt">
            <RunbookIcon />
          </span>
          <span className="rn">
            <b>
              <Highlight text={r.title} q={q} />
            </b>
            <span>{r.subline}</span>
          </span>
          <span className="rc">
            <span className={r.stats.agent ? 'a' : 'a z'} title="Agent steps">
              <AgentIcon />
              {r.stats.agent}
            </span>
            <span className={r.stats.human ? 'h' : 'h z'} title="Human steps">
              <HumanIcon />
              {r.stats.human}
            </span>
          </span>
          <span className="rb">
            <i style={{ width: `${(r.stats.done / r.stats.total) * 100}%` }}></i>
          </span>
          <span className={r.status === 'done' ? 'rf full' : 'rf'}>
            {r.status === 'done' ? '✓' : `${r.stats.done}/${r.stats.total}`}
          </span>
        </Link>
      ))}
    </div>
  )
}

function Highlight({ text, q }: { text: string; q: string }) {
  const at = q ? text.toLowerCase().indexOf(q) : -1
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  )
}

const time = (opened: string | null) => (opened ? new Date(opened).getTime() : 0)
