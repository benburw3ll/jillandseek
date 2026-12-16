import type { Source, Sweep } from '@jillandseek/core'
import { type KeyboardEvent, useEffect, useId, useMemo, useState } from 'react'
import { useSearch } from 'wouter'
import { clearBlock, fetchSources, type SourceList } from '../api/sources.ts'
import { fetchSweeps } from '../api/sweeps.ts'
import { Icon } from '../components/Icon.tsx'
import { useLoad } from '../useLoad.ts'
import './sources-pages.css'

type Access = Source['access']
/** The groups that fold: automatic sources are always shown. */
type Folding = Exclude<Access, 'automatic'>

/** The groups, in the order the page shows them (#46). */
const GROUPS: readonly Access[] = ['automatic', 'capture', 'link']

const ACCESS_WORDS: Record<Access, string> = {
  automatic: 'Read automatically',
  capture: 'Captured from your browser',
  link: 'Link only',
}

const CAPTIONS: Record<Access, string> = {
  automatic: 'Sources read automatically',
  capture: 'Sources captured from your browser',
  link: 'Sources that are only linked to, by the place each covers',
}

const REASON_WORDS: Record<NonNullable<Source['blockedReason']>, string> = {
  'http-403': 'the site refused (403)',
  'http-429': 'the site asked us to slow down (429)',
  challenge: 'the site answered with a bot check',
  robots: 'its robots rules say no',
}

/** How each status is drawn: a quiet word when all is well, the danger colour when it is not. */
const STATUS_TAGS: Record<Source['status'], string> = {
  active: 'source__status',
  blocked: 'source__status source__status--blocked',
  retired: 'source__status source__status--retired',
}

const when = (moment: string) => `${moment.slice(0, 10)} ${moment.slice(11, 16)} UTC`

function statusText(s: Source): string {
  if (s.status === 'blocked')
    return `Blocked: ${s.blockedReason ? REASON_WORDS[s.blockedReason] : 'no reason recorded'}`
  if (s.status === 'retired') return 'Retired'
  return 'Active'
}

/** Lower case with the accents dropped, so the filter finds a place however it is typed. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** One source, with the words the filter looks in made plain once: its name and place, its notes and its check's note. */
type Entry = { source: Source; named: string; noted: string; checked: string }

const entryOf = (source: Source): Entry => ({
  source,
  named: plain(`${source.name} ${source.region}`),
  noted: plain(source.notes ?? ''),
  checked: plain(source.checkNote ?? ''),
})

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })
const byRegion = (a: Entry, b: Entry) =>
  collator.compare(a.source.region, b.source.region) || collator.compare(a.source.name, b.source.name)

/** Every source in the registry, with coverage at the top. */
export function Sources() {
  const load = useLoad<SourceList>((signal) => fetchSources(signal))
  const [lastSweep, setLastSweep] = useState<Sweep | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetchSweeps(controller.signal).then(
      (sweeps) => setLastSweep(sweeps[0] ?? null),
      () => {}, // the page works without it
    )
    return () => controller.abort()
  }, [])

  return (
    <>
      <h1 data-kicker="Registry">Sources</h1>
      {load.state === 'loading' && <p aria-busy="true">Loading sources…</p>}
      {load.state === 'error' && (
        <p role="alert">The sources could not be loaded. Check that Jill and Seek's server is running.</p>
      )}
      {load.state === 'ready' && load.data.items.length === 0 && (
        <div className="empty">
          <p>No sources yet.</p>
          <p>
            Sources appear here once the registry of every place Jill and Seek knows about is added: what each one
            covers, and whether it is read automatically, captured from your browser or only linked to.
          </p>
        </div>
      )}
      {load.state === 'ready' && load.data.items.length > 0 && (
        <>
          {/* Counted from the whole list: the filter below never changes them. */}
          <Coverage sources={load.data.items} />
          <p className="note sweep-note">
            {lastSweep === null
              ? 'No sweep has run yet.'
              : `Last sweep ${when(lastSweep.startedAt)}: ${lastSweep.counts.sourcesRead} of ${lastSweep.counts.sourcesDue} due sources read, ${lastSweep.counts.listingsNew} new listings, ${lastSweep.errors.length} errors.`}
          </p>
          <Registry list={load.data} />
        </>
      )}
    </>
  )
}

/**
 * The registry in three groups by access (#46): the automatic sources always shown, the capture
 * and link groups folded until the owner opens them or the filter finds something in them. A
 * blocked source is shown even in a folded group. A folded group draws no other row, and the
 * filter runs here, without asking the server.
 */
function Registry({ list }: { list: SourceList }) {
  // A link may name what to find (`/sources?find=Example Town`), as a dog's results do (#95).
  const search = useSearch()
  const [query, setQuery] = useState(() => new URLSearchParams(search).get('find') ?? '')
  /** The folds the owner opened or closed since the filter last changed. */
  const [folds, setFolds] = useState<Partial<Record<Folding, boolean>>>({})
  /** The rows whose check the owner opened or closed since the filter last changed (#81). */
  const [checks, setChecks] = useState<Readonly<Record<string, boolean>>>({})
  /** Sources the owner cleared on this visit. */
  const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set())
  const id = useId()

  const groups = useMemo(
    () =>
      GROUPS.map((access) => {
        const entries = list.items.filter((s) => s.access === access).map(entryOf)
        if (access === 'link') entries.sort(byRegion)
        return { access, entries }
      }),
    [list.items],
  )

  // Every word typed must be found in the source's name, the place it covers, its notes or its check's note.
  const words = plain(query).split(/\s+/).filter(Boolean)
  const filtering = words.length > 0
  const shown = groups.map((g) => ({
    ...g,
    matches: filtering
      ? g.entries.filter((e) => words.every((w) => e.named.includes(w) || e.noted.includes(w) || e.checked.includes(w)))
      : g.entries,
  }))
  const found = shown.reduce((n, g) => n + g.matches.length, 0)

  const isOpen = (access: Access, matches: Entry[]) =>
    access === 'automatic' || (folds[access] ?? (filtering && matches.length > 0))

  const filter = (value: string) => {
    setQuery(value)
    setFolds({})
    setChecks({})
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && query !== '') {
      e.preventDefault()
      filter('')
    }
  }

  return (
    <>
      <div className="field source-filter">
        <label htmlFor={`${id}-filter`}>Find a source</label>
        <input
          id={`${id}-filter`}
          value={query}
          onChange={(e) => filter(e.currentTarget.value)}
          onKeyDown={onKeyDown}
          aria-describedby={`${id}-filter-hint`}
          autoComplete="off"
          spellCheck={false}
        />
        <p className="field__hint" id={`${id}-filter-hint`}>
          A town, a county, or part of a name or a note.
        </p>
      </div>
      <p className="status" role="status">
        {!filtering
          ? ''
          : found === 0
            ? `No source matches “${query.trim()}”.`
            : `${found} of ${list.items.length} ${found === 1 ? 'source matches' : 'sources match'}.`}
      </p>
      {shown.map(({ access, entries, matches }) => {
        if (entries.length === 0 || (filtering && matches.length === 0)) return null
        const open = isOpen(access, matches)
        const rows = open ? matches : matches.filter((e) => e.source.status === 'blocked')
        const linkOnly = access === 'link'
        return (
          <section key={access} className={`source-group source-group--${access}`}>
            <h2 className="source-group__title">
              <GroupBar
                access={access}
                count={filtering ? `${matches.length} of ${entries.length}` : String(entries.length)}
                open={open}
                controls={`${id}-${access}`}
                onToggle={() => setFolds({ ...folds, [access]: !open })}
              />
            </h2>
            <div id={`${id}-${access}`}>
              {rows.length > 0 && (
                <div className="table-wrap">
                  <table className={linkOnly ? 'sources-table sources-table--link' : 'sources-table'}>
                    <caption className="visually-hidden">{CAPTIONS[access]}</caption>
                    <thead>
                      {linkOnly ? (
                        <tr>
                          <th scope="col">Covers</th>
                          <th scope="col">Source</th>
                          <th scope="col">Status</th>
                        </tr>
                      ) : (
                        <tr>
                          <th scope="col">Source</th>
                          <th scope="col">Covers</th>
                          <th scope="col">Last read</th>
                          <th scope="col">Status</th>
                          <th scope="col">Listings</th>
                        </tr>
                      )}
                    </thead>
                    <tbody>
                      {rows.map((e, i) => {
                        // The words the name and place don't hold: the notes or the check's note found the row.
                        const rest = filtering ? words.filter((w) => !e.named.includes(w)) : []
                        // Found by its check's note alone: the check opens, so the owner sees why it is here.
                        const byCheck = rest.some((w) => !e.noted.includes(w) && e.checked.includes(w))
                        const checkOpen = checks[e.source.id] ?? byCheck
                        return (
                          <SourceRow
                            key={e.source.id}
                            source={e.source}
                            linkOnly={linkOnly}
                            // A run of one place's sources names the place brightly once, then dimly.
                            repeat={linkOnly && i > 0 && rows[i - 1]?.source.region === e.source.region}
                            // Found by its notes: they are shown, so the owner sees why it is here.
                            why={rest.some((w) => e.noted.includes(w))}
                            checkOpen={checkOpen}
                            onToggleCheck={() => setChecks({ ...checks, [e.source.id]: !checkOpen })}
                            count={list.listingCounts[e.source.id] ?? 0}
                            cleared={cleared.has(e.source.id)}
                            onCleared={() => setCleared(new Set([...cleared, e.source.id]))}
                          />
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )
      })}
    </>
  )
}

/** A group's heading: its words and its count. The capture and link groups' is the fold's button. */
function GroupBar({
  access,
  count,
  open,
  controls,
  onToggle,
}: {
  access: Access
  count: string
  open: boolean
  controls: string
  onToggle: () => void
}) {
  const inside = (
    <>
      <span className="source-group__words">{ACCESS_WORDS[access]}</span>
      <span className="source-group__count">
        {count}
        <span className="visually-hidden"> sources</span>
      </span>
    </>
  )
  if (access === 'automatic') {
    return (
      <span className="source-group__bar">
        <span className="source-group__light" aria-hidden="true" />
        {inside}
      </span>
    )
  }
  return (
    <button
      type="button"
      className="source-group__bar source-group__fold"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
    >
      <Icon name="chevronRight" size={18} />
      {inside}
    </button>
  )
}

function SourceRow({
  source: s,
  linkOnly,
  repeat,
  why,
  checkOpen,
  onToggleCheck,
  count,
  cleared,
  onCleared,
}: {
  source: Source
  linkOnly: boolean
  repeat: boolean
  why: boolean
  checkOpen: boolean
  onToggleCheck: () => void
  count: number
  cleared: boolean
  onCleared: () => void
}) {
  const now = cleared ? { ...s, status: 'active' as const } : s
  const checkId = useId()
  const name = (
    <th scope="row">
      <div className="source__name">
        <a href={s.url} rel="noreferrer noopener" target="_blank" referrerPolicy="no-referrer">
          {s.name}
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
        <button
          type="button"
          className="text-button source__check-button"
          aria-expanded={checkOpen}
          aria-controls={checkId}
          onClick={onToggleCheck}
        >
          <Icon name="chevronRight" size={14} />
          The check<span className="visually-hidden"> for {s.name}</span>
        </button>
      </div>
      {why && s.notes !== null && <p className="source__notes">{s.notes}</p>}
      <div id={checkId} className="source__check" hidden={!checkOpen}>
        {checkOpen && <CheckNote source={s} />}
      </div>
    </th>
  )
  // `data-label` names the column where a narrow screen stacks the row.
  const status = (
    <td data-label="Status">
      <span className={STATUS_TAGS[now.status]}>{statusText(now)}</span>
      {s.status === 'blocked' && !cleared && <ClearBlock source={s} onCleared={onCleared} />}
    </td>
  )
  if (linkOnly) {
    return (
      <tr className="source source--link">
        <td data-label="Covers" className={repeat ? 'source__region source__region--repeat' : 'source__region'}>
          {s.region}
        </td>
        {name}
        {status}
      </tr>
    )
  }
  return (
    <tr className={`source source--${s.access}`}>
      {name}
      <td data-label="Covers">{s.region}</td>
      <td data-label="Last read" className="source__when">
        {s.lastReadAt === null ? 'Never' : when(s.lastReadAt)}
      </td>
      {status}
      <td data-label="Listings" className="source__count">
        {count}
      </td>
    </tr>
  )
}

/**
 * What the check of a source's site found, and when (#81, ADR-0002 point 2): its robots rules and
 * terms, and why it is read, captured or only linked to. A source nobody checked says so.
 */
function CheckNote({ source: s }: { source: Source }) {
  if (s.checkedOn === null && s.checkNote === null) return <p>Not checked yet.</p>
  return (
    <>
      <p className="source__check-when">
        {s.checkedOn === null ? 'Checked, on a day not recorded.' : `Checked ${s.checkedOn}.`}
      </p>
      {s.checkNote !== null && <p>{s.checkNote}</p>}
    </>
  )
}

/**
 * The owner's control for a blocked source (#35, ADR-0002 point 3): when and why it was blocked,
 * a line to check the site's rules first, and a button that asks once before clearing. Clearing
 * starts no read: the sweep reads the source when it is next due.
 */
function ClearBlock({ source: s, onCleared }: { source: Source; onCleared: () => void }) {
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState('')
  const clear = async () => {
    try {
      await clearBlock(s.id)
      onCleared()
    } catch {
      setProblem('The block could not be cleared. Check that Jill and Seek is running.')
    }
  }
  return (
    <div className="clear-block">
      {s.blockedAt !== null && <p>Blocked since {when(s.blockedAt)}.</p>}
      <p>Check the site's robots rules and terms first: a site's "no" is final.</p>
      {asking ? (
        <p className="clear-block__actions">
          <button type="button" className="button button--small" onClick={clear}>
            Yes, clear the block for {s.name}
          </button>
          <button type="button" className="button button--quiet button--small" onClick={() => setAsking(false)}>
            Keep it blocked
          </button>
        </p>
      ) : (
        <button type="button" className="button button--quiet button--small" onClick={() => setAsking(true)}>
          Clear the block<span className="visually-hidden"> for {s.name}</span>
        </button>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  )
}

function Coverage({ sources: all }: { sources: Source[] }) {
  const sources = all.filter((s) => s.status !== 'retired')
  const automatic = sources.filter((s) => s.access === 'automatic').length
  const blocked = sources.filter((s) => s.status === 'blocked').length
  return (
    <dl className="coverage" aria-label="Coverage">
      <div>
        <dt>Sources</dt>
        <dd>{sources.length}</dd>
      </div>
      <div>
        <dt>Read automatically</dt>
        <dd>{automatic}</dd>
      </div>
      <div>
        <dt>Blocked</dt>
        <dd>{blocked}</dd>
      </div>
    </dl>
  )
}
