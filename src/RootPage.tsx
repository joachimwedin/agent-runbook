import { useEffect, useRef, type CSSProperties } from 'react'
import { AgentIcon, ChevronIcon, FolderIcon, HumanIcon, RunbookIcon, SearchIcon } from './icons.tsx'
import { Link } from './Link.tsx'
import { runbookPath } from './route.ts'
import type { Folder } from './store.ts'
import { countSteps, openedAgo, statusOf, stepsOf, type Runbooks, type Stats, type Status } from './model.ts'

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
  // 0 for a top-level runbook, 1 for its child, and so on.
  depth: number
  // A later sibling follows, so the tree line continues past this row.
  mid: boolean
  // Ancestor depths whose tree lines pass through this row.
  rails: number[]
}

// A top-level runbook and all the runbooks nested in it, shown together under the family's status.
interface Family {
  rows: Row[]
  status: Status
  latest: number
}

interface Node {
  file: string
  // Id of the step that holds this runbook in its parent; null at the top.
  step: string | null
  kids: Node[]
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

  const families = familiesOf(runbooks, q)
  const group = (status: Status) => families.filter((f) => f.status === status)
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
        {families.length === 0 ? (
          <p className="empty">No runbooks match “{query.trim()}”.</p>
        ) : (
          <>
            <Group title="In progress" families={group('prog')} q={q} />
            <Group title="Not started" families={group('todo')} q={q} />
            {finished.length > 0 && (
              <>
                <button type="button" className="fold" aria-expanded={open} onClick={() => onShowDone(!showDone)}>
                  <ChevronIcon />
                  <span>Finished</span>
                  <span className="ok">{finished.length}</span>
                  <span className="r">{open ? 'Hide' : 'Show'}</span>
                </button>
                {open && <RowList families={finished} q={q} />}
              </>
            )}
          </>
        )}
      </div>
    </>
  )
}

function familiesOf(runbooks: Runbooks, q: string): Family[] {
  const nested = new Map<string, { file: string; step: string }[]>()
  const isChild = new Set<string>()
  for (const [file, rb] of Object.entries(runbooks)) {
    for (const { step, id } of stepsOf(rb)) {
      if (step.w !== 'runbook' || !runbooks[step.rb] || isChild.has(step.rb)) continue
      isChild.add(step.rb)
      nested.set(file, [...(nested.get(file) ?? []), { file: step.rb, step: id }])
    }
  }

  const placed = new Set<string>()
  const nodeOf = (file: string, step: string | null): Node => {
    placed.add(file)
    const kids = (nested.get(file) ?? []).filter((k) => !placed.has(k.file)).map((k) => nodeOf(k.file, k.step))
    return { file, step, kids }
  }
  const files = Object.keys(runbooks)
  const tops = files.filter((file) => !isChild.has(file)).map((file) => nodeOf(file, null))
  // Runbooks nested only in each other have no top; each unplaced one heads its own family.
  for (const file of files) if (!placed.has(file)) tops.push(nodeOf(file, null))

  const matches = (node: Node): boolean =>
    !q || runbooks[node.file].title.toLowerCase().includes(q) || node.kids.some(matches)
  const rowsOf = (node: Node, depth: number, mid: boolean, rails: number[]): Row[] => {
    const rb = runbooks[node.file]
    const stats = countSteps(runbooks, rb)
    const opened = openedAgo(rb.opened)
    const row: Row = {
      file: node.file,
      title: rb.title,
      subline: node.step === null ? opened : `Step ${node.step} · ${opened}`,
      stats,
      status: statusOf(stats),
      depth,
      mid,
      rails,
    }
    const kids = node.kids.filter(matches)
    const kidRails = mid ? [...rails, depth] : rails
    return [row, ...kids.flatMap((k, i) => rowsOf(k, depth + 1, i < kids.length - 1, kidRails))]
  }

  return tops
    .filter(matches)
    .map((top): Family => {
      const rows = rowsOf(top, 0, false, [])
      const all = filesOf(top)
      const ticked = all.some((file) => runbooks[file].done.length > 0)
      const status = rows[0].status === 'done' ? 'done' : ticked ? 'prog' : 'todo'
      return { rows, status, latest: Math.max(...all.map((file) => time(runbooks[file].opened))) }
    })
    .sort((a, b) => b.latest - a.latest || a.rows[0].title.localeCompare(b.rows[0].title))
}

const filesOf = (node: Node): string[] => [node.file, ...node.kids.flatMap(filesOf)]

function Group({ title, families, q }: { title: string; families: Family[]; q: string }) {
  if (families.length === 0) return null
  return (
    <>
      <div className="rh">
        {title} <b>{families.length}</b>
        <span></span>
      </div>
      <RowList families={families} q={q} />
    </>
  )
}

function RowList({ families, q }: { families: Family[]; q: string }) {
  const rows = families.flatMap((f) => f.rows)
  return (
    <div className="rg">
      {rows.map((r) => (
        <Link
          key={r.file}
          to={runbookPath(r.file)}
          className={`rr ${r.status}${r.depth ? ' kid' : ''}${r.mid ? ' mid' : ''}`}
          style={r.depth ? ({ '--d': r.depth } as CSSProperties) : undefined}
        >
          {r.rails.map((d) => (
            <span key={d} className="tl" style={{ '--d': d } as CSSProperties}></span>
          ))}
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
            <span className="a" title="Agent steps">
              <AgentIcon />
              {r.stats.agent}
            </span>
            <span className="h" title="Human steps">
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
