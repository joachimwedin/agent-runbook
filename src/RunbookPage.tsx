import { Fragment, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { parseRunbookLink } from '../schema/links.ts'
import { AgentIcon, CheckIcon, CopyIcon, HumanIcon, RunbookIcon } from './icons.tsx'
import { Link } from './Link.tsx'
import {
  countSteps,
  isDone,
  parentOf,
  stepName,
  stepsOf,
  type LogEvent,
  type NumberedStep,
  type Runbook,
  type Runbooks,
} from './model.ts'
import { navigate, runbookPath } from './route.ts'

interface Props {
  file: string
  runbooks: Runbooks
  // The runbook's events, oldest first.
  history: LogEvent[]
  focus: string | undefined
  onSave(file: string, runbook: Runbook): void
}

// How a card is shown, apart from being done: opened by its header, or animating. Cards start closed.
interface CardLook {
  open?: boolean
  just?: boolean
  flash?: boolean
}

const WHO = { agent: 'Agent', human: 'Human', runbook: 'Runbook' }
const ROLE_ICONS = { agent: AgentIcon, human: HumanIcon, runbook: RunbookIcon }
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function RunbookPage({ file, runbooks, history, focus, onSave }: Props) {
  const rb = runbooks[file]
  const steps = stepsOf(rb)
  const parent = parentOf(runbooks, file)
  const [looks, setLooks] = useState<Record<string, CardLook>>(() => (focus ? { [focus]: { flash: true } } : {}))
  const [poppedSection, setPoppedSection] = useState<number | null>(null)
  const header = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const patchLook = (id: string, change: CardLook) => setLooks((all) => ({ ...all, [id]: { ...all[id], ...change } }))
  const later = (ms: number, then: () => void) => setTimeout(then, ms)

  useEffect(() => {
    onSave(file, { ...runbooks[file], opened: new Date().toISOString() })
    // Mounted once per visit: content changes while the runbook is open must not write `opened` again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    document.title = rb.title
  }, [rb.title])

  // Cmd+C (Ctrl+C) with nothing selected copies the name of the step under the pointer, or of the focused step.
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      const selection = getSelection()
      if (selection && !selection.isCollapsed) return
      const card = document.querySelector('.cd:hover') ?? document.activeElement?.closest('.cd')
      if (!card || !e.clipboardData) return
      const name = stepName(runbooks, file, card.id.slice(1))
      e.preventDefault()
      e.clipboardData.setData('text/plain', name)
      setCopied(name)
      clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(null), 2000)
    }
    document.addEventListener('copy', onCopy)
    return () => document.removeEventListener('copy', onCopy)
  }, [runbooks, file])
  useEffect(() => () => clearTimeout(copiedTimer.current), [])

  useLayoutEffect(() => {
    if (!focus) {
      scrollTo(0, 0)
      return
    }
    document.getElementById('c' + focus)?.scrollIntoView({ block: 'center' })
    const t = later(1200, () => patchLook(focus, { flash: false }))
    return () => clearTimeout(t)
  }, [focus])

  useLayoutEffect(() => {
    const pad = () => {
      const height = header.current?.parentElement?.getBoundingClientRect().height ?? 0
      document.documentElement.style.scrollPaddingTop = Math.ceil(height + 12) + 'px'
    }
    pad()
    addEventListener('resize', pad)
    return () => removeEventListener('resize', pad)
  })

  const sectionStats = (book: Runbook, i: number) => {
    const own = stepsOf(book).filter((s) => s.section === i)
    const done = own.filter((s) => isDone(runbooks, book, s)).length
    return { n: own.length, done, full: done === own.length }
  }

  function tick(s: NumberedStep, checked: boolean) {
    if (s.step.w === 'runbook') return
    const done = checked ? [...new Set([...rb.done, s.id])] : rb.done.filter((id) => id !== s.id)
    const next = { ...rb, done }
    onSave(file, next)
    if (checked) {
      patchLook(s.id, { open: false, just: true })
      later(700, () => patchLook(s.id, { just: false }))
    }
    if (sectionStats(next, s.section).full && !sectionStats(rb, s.section).full) {
      setPoppedSection(s.section)
      later(500, () => setPoppedSection(null))
    }
  }

  const toggleCard = (s: NumberedStep) => patchLook(s.id, { open: !looks[s.id]?.open })

  const total = countSteps(runbooks, rb, steps)

  return (
    <>
      <header className="w top">
        <nav className="crumb" aria-label="Breadcrumb">
          <Link to="/">All runbooks</Link>
          {parent ? (
            <>
              <span>›</span>
              <Link to={runbookPath(parent.file, parent.id)}>{runbooks[parent.file].title}</Link>
              <span>›</span>
              <span className="cur">
                {parent.id} {parent.title}
              </span>
            </>
          ) : (
            <>
              <span>›</span>
              <span className="cur">{rb.title}</span>
            </>
          )}
        </nav>
        <h1>{rb.title}</h1>
        {!parent && rb.subtitle && <p className="sub">{rb.subtitle}</p>}
      </header>
      <div className="pg">
        <div
          ref={header}
          className="w pgr"
          id="top"
          title="Back to top"
          onClick={() => scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })}
        >
          <span className="bar">
            <i id="bar" style={{ width: `${(total.done / total.total) * 100}%` }}></i>
          </span>
          <span className="cnt" id="cnt">
            {total.done} of {total.total} steps
          </span>
        </div>
      </div>
      <section className="w intro">
        {rb.summary && <p className="summary">{rb.summary}</p>}
        <nav className="ix" aria-label="Sections" style={{ '--dg': String(rb.sections.length).length } as object}>
          <div className="ixc" id="ix">
            {rb.sections.map((g, i) => {
              const st = sectionStats(rb, i)
              const agent = g.steps.filter((s) => s.w === 'agent').length
              const human = g.steps.filter((s) => s.w === 'human').length
              const go = (e: MouseEvent) => {
                e.preventDefault()
                document.getElementById('g' + i)?.scrollIntoView({ block: 'start' })
              }
              return (
                <a
                  key={i}
                  href={`#g${i}`}
                  onClick={go}
                  className={st.full ? 'xr full' : 'xr'}
                  title={`${g.n}: ${agent} agent, ${human} human`}
                >
                  <span className="xn">{i + 1}</span>
                  <span className="xt">
                    <span className="xtt">{g.n}</span>
                    {g.s && <span className="xsm">{g.s}</span>}
                  </span>
                  <span className="xc">
                    <span className="a">
                      <AgentIcon />
                      {agent}
                    </span>
                    <span className="h">
                      <HumanIcon />
                      {human}
                    </span>
                  </span>
                  <span className="xf">{st.full ? '✓' : `${st.done}/${st.n}`}</span>
                </a>
              )
            })}
          </div>
        </nav>
      </section>
      <div className="w list">
        {rb.sections.map((g, i) => {
          const st = sectionStats(rb, i)
          return (
            <section className="grp" id={'g' + i} key={i}>
              <h2 className={'gh' + (st.full ? ' full' : '') + (poppedSection === i ? ' just' : '')} id={'h' + i}>
                <span>
                  <span className="gno">{i + 1}.</span> {g.n}
                </span>
                <span className="gst">{st.full ? 'Complete' : `${st.done} of ${st.n} done`}</span>
              </h2>
              {g.y && (
                <p className="gy">
                  <b>Why:</b> <Rich text={g.y} runbooks={runbooks} />
                </p>
              )}
              <div className="gcards">
                {steps
                  .filter((s) => s.section === i)
                  .map((s) => (
                    <StepCard
                      key={s.id}
                      s={s}
                      runbooks={runbooks}
                      file={file}
                      events={history.filter((e) => e.step === s.id)}
                      done={isDone(runbooks, rb, s)}
                      look={looks[s.id] ?? {}}
                      onTick={(checked) => tick(s, checked)}
                      onToggle={() => toggleCard(s)}
                    />
                  ))}
              </div>
            </section>
          )
        })}
      </div>
      {copied && (
        <div className="toast" role="status">
          <b>Copied</b> {copied}
        </div>
      )}
    </>
  )
}

interface CardProps {
  s: NumberedStep
  runbooks: Runbooks
  file: string
  events: LogEvent[]
  done: boolean
  look: CardLook
  onTick(checked: boolean): void
  onToggle(): void
}

function StepCard({ s: { step, id }, runbooks, file, events, done, look, onTick, onToggle }: CardProps) {
  const nested = step.w === 'runbook'
  const child = nested ? runbooks[step.rb] : undefined
  const Icon = ROLE_ICONS[step.w]
  // The reference stylesheet hides a not-done body with `shut` and shows a done body with `open`.
  const shown = done ? look.open && 'open' : !look.open && 'shut'
  const classes = ['cd', done && 'on', shown, look.just && 'just', look.flash && 'flash']

  const onHeaderClick = (e: MouseEvent) => {
    if ((e.target as Element).closest('.ck')) return
    onToggle()
  }

  return (
    <article className={classes.filter(Boolean).join(' ')} id={'c' + id}>
      <div className="hd" onClick={onHeaderClick}>
        <input
          type="checkbox"
          className={nested ? 'ck rbk' : 'ck'}
          id={'k' + id}
          checked={done}
          onChange={(e) => onTick(e.target.checked)}
          onClick={
            nested
              ? (e) => {
                  e.preventDefault()
                  navigate(runbookPath(step.rb))
                }
              : undefined
          }
          aria-label={`${id} done${nested ? ' (ticks itself when the runbook is finished)' : ''}`}
        />
        <span className="id">{id}</span>
        <span className="ttl">{step.t}</span>
        <span
          className={`who ${step.w}`}
          title={step.w === 'runbook' ? `Runbook: ${child ? child.title : step.rb}` : `${WHO[step.w]} step`}
        >
          <Icon />
          <span className="sr">{WHO[step.w]}</span>
        </span>
      </div>
      <div className="bd">
        {step.w === 'runbook' ? (
          <NestedBody text={step.do} file={step.rb} child={child} runbooks={runbooks} />
        ) : (
          <>
            <div className="sx do">
              <h4>Do</h4>
              <p>
                <Rich text={step.do} runbooks={runbooks} />
              </p>
              {step.c !== undefined && <CommandBox commands={[step.c].flat()} />}
            </div>
            <div className="sx ex">
              <h4>Expect</h4>
              <p>
                <Rich text={step.ex} runbooks={runbooks} />
              </p>
            </div>
            <div className="sx no">
              <h4>If not</h4>
              <p>
                <Rich text={step.no} runbooks={runbooks} />
              </p>
            </div>
          </>
        )}
        {events.length > 0 && <StepHistory events={events} file={file} runbooks={runbooks} />}
      </div>
    </article>
  )
}

function NestedBody({ text, file, child, runbooks }: { text: string; file: string; child?: Runbook; runbooks: Runbooks }) {
  const st = child ? countSteps(runbooks, child) : { done: 0, total: 0 }
  return (
    <div className="sx do">
      <h4>Do</h4>
      <p>
        <Rich text={text} runbooks={runbooks} />
      </p>
      <div className="rbp">
        <span className="rb">
          <i style={{ width: `${st.total ? (st.done / st.total) * 100 : 0}%` }}></i>
        </span>
        <span className="n">
          {st.done} of {st.total} steps
        </span>
        <Link className="rbo" to={runbookPath(file)}>
          Open runbook →
        </Link>
      </div>
    </div>
  )
}

function CommandBox({ commands }: { commands: string[] }) {
  return (
    <div className="cm">
      <pre>
        {commands.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && '\n'}
            <span className="ln">{c}</span>
          </Fragment>
        ))}
      </pre>
      <CopyButton text={commands.join('\n')} label={commands.length > 1 ? `Copy all ${commands.length} commands` : 'Copy command'} />
    </div>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setCopied(false), 1400)
      },
      () => {},
    )

  return (
    <button className={copied ? 'cp done' : 'cp'} type="button" onClick={copy} aria-label={label}>
      <CopyIcon />
      <CheckIcon />
    </button>
  )
}

// The last events show; the earlier ones fold behind a link that counts them and their failures.
const SHOWN_EVENTS = 3
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

function StepHistory({ events, file, runbooks }: { events: LogEvent[]; file: string; runbooks: Runbooks }) {
  const [unfolded, setUnfolded] = useState(false)
  const [output, setOutput] = useState<string | null>(null)
  const earlier = events.slice(0, -SHOWN_EVENTS)
  const failed = earlier.filter((e) => e.event === 'failed').length
  const shown = unfolded ? events : events.slice(-SHOWN_EVENTS)
  const last = new Date(events[events.length - 1].at)

  return (
    <div className="sx hi">
      <h4>History</h4>
      <ul className="hl">
        {!unfolded && earlier.length > 0 && (
          <li className="more">
            <button type="button" onClick={() => setUnfolded(true)}>
              {earlier.length} earlier {earlier.length === 1 ? 'event' : 'events'}
              {failed > 0 && `, ${failed} failed`}
            </button>
          </li>
        )}
        {shown.map((e, i) => (
          <li key={`${events.length - shown.length + i}`} className={e.event === 'failed' ? 'bad' : undefined}>
            <span className="t">{timeOf(new Date(e.at), last)}</span>
            <span className="n">
              <Rich text={e.note} runbooks={runbooks} />
              {e.out && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="o"
                    aria-expanded={output === e.out}
                    onClick={() => setOutput(output === e.out ? null : e.out!)}
                  >
                    output
                  </button>
                </>
              )}
            </span>
            {e.out && output === e.out && <OutputBox file={file} name={e.out} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

// The time of day, after the date when the event is on another day than the step's last event.
function timeOf(d: Date, last: Date): string {
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === last.toDateString()) return time
  const year = d.getFullYear() === last.getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year} ${time}`
}

function OutputBox({ file, name }: { file: string; name: string }) {
  const [text, setText] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    const url = `/api/runbooks/${encodeURIComponent(file.replace(/\.json$/, ''))}/out/${encodeURIComponent(name)}`
    fetch(url)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`${res.status} ${res.statusText}`))))
      .then(
        (body) => current && setText(body),
        (e: Error) => current && setText(`Could not load ${name}: ${e.message}`),
      )
    return () => {
      current = false
    }
  }, [file, name])

  return (
    <div className="cm ob">
      <pre>{text ?? ''}</pre>
      <CopyButton text={text ?? ''} label="Copy output" />
    </div>
  )
}

const CODE_OR_LINK = /(`[^`]+`|\[[^\]]+\]\([^)\s]+\))/
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/

// Renders `code`, **bold**, [text](http(s) URL) and [text](runbook name[/step id]) links; the rest is plain text.
function Rich({ text, runbooks }: { text: string; runbooks: Runbooks }) {
  return text.split(CODE_OR_LINK).map((part, i) => {
    const link = part.match(LINK)
    if (!link) return <Inline key={i} text={part} />
    // Only http(s) becomes an outside link, so a javascript: URL in a runbook file can never run.
    if (/^https?:\/\/./i.test(link[2])) {
      return (
        <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer">
          <Inline text={link[1]} />
        </a>
      )
    }
    const target = parseRunbookLink(link[2])
    if (target && runbooks[target.file]) {
      return (
        <Link key={i} to={runbookPath(target.file, target.id)}>
          <Inline text={link[1]} />
        </Link>
      )
    }
    return <Inline key={i} text={part} />
  })
}

function Inline({ text }: { text: string }) {
  const parts: ReactNode[] = []
  text.split(/(`[^`]+`)/).forEach((part, i) => {
    if (/^`[^`]+`$/.test(part)) parts.push(<code key={i}>{part.slice(1, -1)}</code>)
    else {
      part.split(/(\*\*[^*]+\*\*)/).forEach((bit, j) => {
        parts.push(/^\*\*[^*]+\*\*$/.test(bit) ? <b key={`${i}.${j}`}>{bit.slice(2, -2)}</b> : bit)
      })
    }
  })
  return parts
}
