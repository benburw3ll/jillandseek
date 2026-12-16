import {
  HELD_ORDER_WORDS,
  type HeldPairList,
  type Listing,
  type PairBand,
  type PairList,
  type PairVerdict,
  type Verdict,
  type VerdictCounts,
} from '@jillandseek/core'
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { fetchSources } from '../api/sources.ts'
import { giveVerdict, takeBackVerdict } from '../api/verdicts.ts'
import { Choice } from '../components/Choice.tsx'
import { DogPhoto } from '../components/DogPhoto.tsx'
import { Icon } from '../components/Icon.tsx'
import { PairMessage } from '../components/PairMessage.tsx'
import { PhotoPair } from '../components/PhotoPair.tsx'
import { Switch } from '../components/Switch.tsx'
import { useLoad } from '../useLoad.ts'
import { type HeldSheetRow, heldLines, heldRows } from './heldRows.ts'
import { KIND_WORDS } from './ListingCard.tsx'
import {
  type At,
  atOf,
  type BoardRow,
  type Candidate,
  type CandidateKey,
  keyAt,
  nextAfter,
  sheetRows,
  step,
} from './sheetRows.ts'
import { useHeldPairs, usePairs, usePendingFocus, withHeldVerdict, withVerdict } from './usePairs.ts'
import {
  Pager,
  TAKE_BACK_KEY,
  VERDICT_KEYS,
  VERDICT_WORDS,
  VerdictTag,
  VerdictTools,
  verdictOfKey,
  worthTelling,
} from './Verdict.tsx'
import './dog-page.css'
import './sheet.css'

// The contact sheet (#99, ADR-0008, ADR-0010): one row per lost post, its photo first and its
// likeliest candidates beside it, so many lost dogs are checked against their best candidates at
// a glance. Opening a candidate shows the two photos large, side by side, with the reasons and
// both posts. Photos settle a pair, but a pair is a ranking, never an identification
// (ADR-0001 point 3): each candidate shows its band, never a score. What the owner saw is kept as
// the pair's verdict (ADR-0012), by mouse or by one key each, and a ruled-out candidate leaves at
// once. Every lost post is reached a page at a time.
//
// The sheet also lays out the other way round (#105): one row per dog a pound, a shelter, the
// police or a vet holds now, the most urgent first, with the lost posts that might be it beside
// it, by verdict and best first. The address keeps the choice (`?by=held`). A row says how long
// the dog has been held, never how long it has left.

const BAND_WORDS: Record<PairBand, string> = { strong: 'Strong', possible: 'Possible' }

const NOT_AN_ID = 'A pair is a ranking, not an identification. Go and see the dog, in person.'

/** The two ways to lay out the sheet: by lost post, or by dog held now (#105). */
type By = 'lost' | 'held'
const BY_OPTIONS = ['lost', 'held'] as const satisfies readonly By[]
const BY_WORDS: Record<By, string> = { lost: 'By lost post', held: 'By dog held now' }

/** What the sheet says, laid out either way. */
const WORDS: Record<
  By,
  {
    lead: string
    loading: string
    failed: string
    rows: (n: number) => string
    candidates: (n: number) => string
    sheet: string
    noneElsewhere: string
    /** The viewer's title words for a row and for a candidate. */
    row: string
    candidate: string
    /** The two photos in the viewer, the row's side first. */
    sides: [string, string]
    pages: string
  }
> = {
  lost: {
    lead: "Each lost post's photo, with its likeliest candidates beside it, best first. Open a candidate to see the two photos large, side by side.",
    loading: 'Loading the lost posts and their candidates…',
    failed: "The lost posts could not be loaded. Check that Jill and Seek's server is running.",
    rows: (n) => count(n, 'lost post', 'lost posts'),
    candidates: (n) => count(n, 'candidate', 'candidates'),
    sheet: 'Lost posts, the one with the best pair first',
    noneElsewhere: 'No candidate is on another site than its lost post.',
    row: 'Lost post',
    candidate: 'candidate',
    sides: ['The lost post', 'The candidate'],
    pages: 'Pages of lost posts',
  },
  held: {
    lead: `Each dog a pound, a shelter, the police or a vet holds now, with the lost posts that might be it beside it. ${HELD_ORDER_WORDS} A row says how long a dog has been held, never how long it has left.`,
    loading: 'Loading the dogs held now and their lost posts…',
    failed: "The dogs held now could not be loaded. Check that Jill and Seek's server is running.",
    rows: (n) => count(n, 'dog held now', 'dogs held now'),
    candidates: (n) => count(n, 'lost post', 'lost posts'),
    sheet: 'Dogs held now, the most urgent first',
    noneElsewhere: 'No lost post is on another site than its held dog.',
    row: 'Held dog',
    candidate: 'lost post',
    sides: ['The dog held now', 'The lost post'],
    pages: 'Pages of dogs held now',
  },
}

/** Where the focus goes when the candidate it was on leaves and none follows. */
const SHEET_ID = 'sheet-rows'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const wholeOf = (text: string | null) => (text !== null && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : null)

/** The breed words, the nearest thing a post has to a name. */
const breedOf = (l: Listing) => (l.traits.breeds.length > 0 ? l.traits.breeds.join(', ') : 'Breed not given')

/** The day the post gives, or the day it was first seen. */
const dayOf = (l: Listing) => (l.postedAt !== null ? l.postedAt.slice(0, 10) : `seen ${l.firstSeenAt.slice(0, 10)}`)

const placeOf = (l: Listing) => l.town ?? (l.county !== null ? `${l.county} County` : 'Place not given')

/** What a stand-in for the photo says: the breed and colour words that are known. */
const wordsOf = (l: Listing) => [l.traits.breeds.join(', '), l.traits.colors.join(', ')]

/** The keys a candidate answers to, for assistive technology. */
const TILE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'N', 'M', 'L', 'U'].join(' ')

/** Whether a key press is typing in a field, where every key is the field's. */
const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement

const loadNames = (signal: AbortSignal) =>
  fetchSources(signal).then(
    (list) => Object.fromEntries(list.items.map((s) => [s.id, s.name])),
    (): Record<string, string> => ({}), // the links fall back to the source id
  )

export function Sheet() {
  const search = new URLSearchParams(useSearch())
  const page = wholeOf(search.get('page')) ?? 1
  const by: By = search.get('by') === 'held' ? 'held' : 'lost'
  const [, navigate] = useLocation()
  const [ruledOut, setRuledOut] = useState(false)
  const names = useLoad(loadNames)
  const shared = {
    page,
    ruledOut,
    onRuledOut: setRuledOut,
    names: names.state === 'ready' ? names.data : {},
    namesReady: names.state !== 'loading',
  }
  return (
    <>
      <h1 data-kicker="Cross-check">Contact sheet</h1>
      <p className="lead">{WORDS[by].lead}</p>
      <p className="standing-note">
        <span className="standing-note__text">{NOT_AN_ID}</span>
      </p>
      <div className="sheet-by">
        <Choice
          id="sheet-by"
          label="Lay out the sheet"
          value={by}
          options={BY_OPTIONS}
          words={BY_WORDS}
          onChange={(to) => navigate(to === 'held' ? '/sheet?by=held' : '/sheet')}
        />
      </div>
      {by === 'held' ? <HeldSheet {...shared} /> : <LostSheet {...shared} />}
    </>
  )
}

type SheetProps = {
  page: number
  ruledOut: boolean
  onRuledOut: (on: boolean) => void
  names: Record<string, string>
  namesReady: boolean
}

/** Loading, a failure, or the board once the list and the sources' names are in. */
function Loaded<L>({
  by,
  list,
  failed,
  namesReady,
  children,
}: {
  by: By
  list: L | null
  failed: boolean
  namesReady: boolean
  children: (list: L) => ReactNode
}) {
  if (failed && list === null) return <p role="alert">{WORDS[by].failed}</p>
  if (list === null || !namesReady) return <p aria-busy="true">{WORDS[by].loading}</p>
  return children(list)
}

/** The sheet by lost post: one row per lost post, its candidates best first. */
function LostSheet({ page, ruledOut, onRuledOut, names, namesReady }: SheetProps) {
  const pairs = usePairs({ ruledOut, page })
  return (
    <Loaded by="lost" list={pairs.list} failed={pairs.failed} namesReady={namesReady}>
      {(list: PairList) => (
        <Board
          by="lost"
          drawn={list}
          rowsOf={(elsewhereOnly) => sheetRows(list.items, elsewhereOnly)}
          head={(row) => <LostHead lost={row.lost} />}
          more={(row) => (
            <Link href={list.page.at > 1 ? `/lost-posts?page=${list.page.at}` : '/lost-posts'}>
              {count(row.more, 'more candidate', 'more candidates')} on Lost posts
            </Link>
          )}
          empty={list.items.length === 0 ? <NoLostPairs list={list} /> : null}
          verdicts={list.verdicts}
          page={list.page}
          pagerPath="/sheet"
          names={names}
          ruledOut={ruledOut}
          onRuledOut={onRuledOut}
          keepRuledOut={() => Boolean(pairs.query().ruledOut)}
          onVerdict={(lostId, listingId, verdict, keep) =>
            pairs.change((l) => withVerdict(l, lostId, listingId, verdict, keep))
          }
        />
      )}
    </Loaded>
  )
}

/** The sheet by dog held now (#105): one row per held dog, the most urgent first, its lost posts beside it. */
function HeldSheet({ page, ruledOut, onRuledOut, names, namesReady }: SheetProps) {
  const pairs = useHeldPairs({ ruledOut, page })
  return (
    <Loaded by="held" list={pairs.list} failed={pairs.failed} namesReady={namesReady}>
      {(list: HeldPairList) => (
        <Board
          by="held"
          drawn={list}
          rowsOf={(elsewhereOnly, expanded) => heldRows(list.rows, elsewhereOnly, expanded)}
          head={(row) => <HeldHead row={row} names={names} />}
          more={(row, expand) => (
            <button type="button" className="text-button" onClick={expand}>
              {count(row.more, 'more lost post', 'more lost posts')}
            </button>
          )}
          empty={list.rows.length === 0 ? <NoHeldPairs list={list} /> : null}
          verdicts={list.verdicts}
          page={list.page}
          pagerPath="/sheet?by=held"
          names={names}
          ruledOut={ruledOut}
          onRuledOut={onRuledOut}
          keepRuledOut={() => Boolean(pairs.query().ruledOut)}
          onVerdict={(lostId, listingId, verdict, keep) =>
            pairs.change((l) => withHeldVerdict(l, lostId, listingId, verdict, keep))
          }
        />
      )}
    </Loaded>
  )
}

function NoLostPairs({ list }: { list: PairList }) {
  return list.counts.lostPosts === 0 ? (
    <p>No lost posts are held yet, so there is nothing to lay out.</p>
  ) : (
    <p>None of the {count(list.counts.lostPosts, 'lost post', 'lost posts')} has a likely pair right now.</p>
  )
}

function NoHeldPairs({ list }: { list: HeldPairList }) {
  return list.counts.held === 0 ? (
    <p>No dog held now is in the lists read, so there is nothing to lay out.</p>
  ) : (
    <p>None of the {count(list.counts.held, 'dog held now', 'dogs held now')} has a likely lost post right now.</p>
  )
}

/** The rows, the switches, the keys, and the candidate that is open. */
function Board<R extends BoardRow>({
  by,
  drawn,
  rowsOf,
  head,
  more,
  empty,
  verdicts,
  page,
  pagerPath,
  names,
  ruledOut,
  onRuledOut,
  keepRuledOut,
  onVerdict,
}: {
  by: By
  /** The list as drawn: a new one is the moment a pending focus moves. */
  drawn: unknown
  rowsOf: (elsewhereOnly: boolean, expanded: ReadonlySet<number>) => R[]
  /** The row's own listing, first in the row. */
  head: (row: R) => ReactNode
  /** What reaches a row's candidates past the first six. */
  more: (row: R, expand: () => void) => ReactNode
  /** What the sheet says when the list has no row at all, or null. */
  empty: ReactNode
  verdicts: VerdictCounts
  page: { at: number; of: number }
  pagerPath: string
  names: Record<string, string>
  ruledOut: boolean
  onRuledOut: (on: boolean) => void
  keepRuledOut: () => boolean
  onVerdict: (lostId: number, listingId: number, verdict: PairVerdict | null, keep: boolean) => void
}) {
  const [elsewhereOnly, setElsewhereOnly] = useState(false)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())
  const [open, setOpen] = useState<CandidateKey | null>(null)
  const [message, setMessage] = useState('')
  const id = useId()
  const keysId = useId()
  const focusNext = usePendingFocus(drawn)
  const words = WORDS[by]
  const rows = rowsOf(elsewhereOnly, expanded)
  const openAt = atOf(rows, open)
  const tileId = (at: At | null) => {
    const key = keyAt(rows, at)
    return key === null ? '' : `${id}-${key.lost}-${key.listing}`
  }

  /** Gives the candidate at `at` a verdict, or takes it back with null. */
  const judge = async (at: At, verdict: Verdict | null, note = '') => {
    const candidate = rows[at.row]?.candidates[at.col]
    if (candidate === undefined || (verdict === null && candidate.verdict === null)) return
    const keep = keepRuledOut()
    const { lost, listing } = candidate
    setMessage('')
    let held: PairVerdict | null = null
    try {
      if (verdict === null) await takeBackVerdict(lost.id, listing.id)
      else held = await giveVerdict(lost.id, listing.id, { verdict, note })
    } catch {
      setMessage('The verdict could not be saved. Check that Jill and Seek is running.')
      return
    }
    if (held?.verdict === 'not-it' && !keep) {
      // It leaves at once: the next candidate takes its place, on the sheet or in the open pair.
      const next = nextAfter(rows, at)
      if (open !== null) setOpen(next)
      if (next === null) focusNext([SHEET_ID])
      else if (open === null) focusNext([`${id}-${next.lost}-${next.listing}`, SHEET_ID])
    }
    onVerdict(lost.id, listing.id, held, keep)
    setMessage(
      held === null
        ? 'Taken back: the pair shows as not compared.'
        : held.verdict === 'not-it'
          ? keep
            ? 'Ruled out: not this dog.'
            : 'Ruled out: not this dog. It leaves the sheet.'
          : `Kept as ${VERDICT_WORDS[held.verdict].toLowerCase()}.`,
    )
  }

  /** The keys on a candidate's tile: the arrows move between candidates, and N, M, L and U judge it. */
  const onTileKey = (e: KeyboardEvent, at: At) => {
    const to = step(rows, at, e.key)
    if (to !== null) {
      e.preventDefault()
      document.getElementById(tileId(to))?.focus()
      return
    }
    const verdict = verdictOfKey(e)
    if (verdict === undefined) return
    e.preventDefault()
    void judge(at, verdict)
  }

  const move = (to: At) => {
    setOpen(keyAt(rows, to))
    document.getElementById(tileId(to))?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
  const close = () => {
    const back = document.getElementById(tileId(openAt))
    setOpen(null)
    back?.focus()
  }

  const ruledOutNote =
    verdicts.ruledOut > 0 ? (
      <p className="note">{count(verdicts.ruledOut, 'pair is', 'pairs are')} ruled out by eye.</p>
    ) : null
  const ruledOutSwitch = (
    <Switch
      checked={ruledOut}
      onChange={(on) => {
        setOpen(null)
        setMessage('')
        onRuledOut(on)
      }}
    >
      Show ruled-out candidates
    </Switch>
  )

  if (empty !== null) {
    return (
      <>
        {(ruledOut || verdicts.ruledOut > 0) && <div className="sheet-tools">{ruledOutSwitch}</div>}
        <div className="empty">
          {empty}
          {ruledOutNote}
          <p>
            <Link href="/lost-posts">The Lost posts page</Link> says what was searched, and{' '}
            <Link href="/sources">the Sources page</Link> what each site said.
          </p>
        </div>
      </>
    )
  }

  const candidates = rows.reduce((n, r) => n + r.candidates.length, 0)

  return (
    <>
      <div className="sheet-tools">
        <Switch
          checked={elsewhereOnly}
          onChange={(on) => {
            setElsewhereOnly(on)
            setOpen(null)
          }}
        >
          Only candidates on another site
        </Switch>
        {ruledOutSwitch}
        <p className="status" role="status">
          {message ||
            (rows.length === 0
              ? words.noneElsewhere
              : `${words.rows(rows.length)}, ${words.candidates(candidates)} shown.`)}
        </p>
      </div>
      {ruledOutNote}
      <p className="sheet-keys" id={keysId}>
        <span className="sheet-keys__title">Keys</span> <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> move between
        candidates · <kbd>Enter</kbd> opens one · <kbd>{VERDICT_KEYS['not-it'].toUpperCase()}</kbd>{' '}
        {VERDICT_WORDS['not-it']} · <kbd>{VERDICT_KEYS.maybe.toUpperCase()}</kbd> {VERDICT_WORDS.maybe} ·{' '}
        <kbd>{VERDICT_KEYS.likely.toUpperCase()}</kbd> {VERDICT_WORDS.likely} · <kbd>{TAKE_BACK_KEY.toUpperCase()}</kbd>{' '}
        takes a verdict back · <kbd>Esc</kbd> closes
      </p>
      <ol className="sheet" id={SHEET_ID} tabIndex={-1} aria-label={words.sheet}>
        {rows.map((row, r) => (
          <Row
            key={row.head.id}
            by={by}
            row={row}
            head={head(row)}
            more={more(row, () => setExpanded((was) => new Set([...was, row.head.id])))}
            tileId={(col) => tileId({ row: r, col })}
            keysId={keysId}
            onOpen={(col) => move({ row: r, col })}
            onKey={(e, col) => onTileKey(e, { row: r, col })}
          />
        ))}
      </ol>
      <Pager page={page} path={pagerPath} label={words.pages} />
      {openAt !== null && (
        <Viewer
          by={by}
          rows={rows}
          at={openAt}
          names={names}
          onMove={move}
          onClose={close}
          onJudge={(verdict, note) => judge(openAt, verdict, note)}
        />
      )}
    </>
  )
}

/** The lost post a row is about: its photo and what it says. */
function LostHead({ lost }: { lost: Listing }) {
  return (
    <figure className="sheet-row__lost">
      <span className="sheet-photo">
        <DogPhoto url={lost.photoUrls[0]} alt={`The lost dog: ${breedOf(lost)}`} words={wordsOf(lost)} />
      </span>
      <figcaption className="sheet-caption">
        <span className="sheet-caption__kind sheet-caption__kind--lost">{KIND_WORDS.lost}</span>
        <span className="sheet-caption__title">{breedOf(lost)}</span>
        <span className="sheet-caption__meta">{dayOf(lost)}</span>
        <span className="sheet-caption__meta">{placeOf(lost)}</span>
      </figcaption>
    </figure>
  )
}

/**
 * The held dog a row is about (#105): its photo, how long it has been held and by whom, the law's
 * shortest hold once the days reach it, and an adopter when one is or may be waiting.
 */
function HeldHead({ row, names }: { row: HeldSheetRow; names: Record<string, string> }) {
  const { listing } = row.held
  const lines = heldLines(row, names[listing.sourceId] ?? listing.sourceId)
  return (
    <figure className="sheet-row__lost">
      <span className="sheet-photo">
        <DogPhoto url={listing.photoUrls[0]} alt={`The dog held now: ${breedOf(listing)}`} words={wordsOf(listing)} />
      </span>
      <figcaption className="sheet-caption">
        <span className="sheet-caption__kind sheet-caption__kind--lost">{KIND_WORDS[listing.kind]}</span>
        <span className="sheet-caption__title">{breedOf(listing)}</span>
        {lines.map((line, i) => (
          <span
            key={line}
            className={row.urgency !== null && i === lines.length - 1 ? 'sheet-caption__urgent' : 'sheet-caption__held'}
          >
            {line}
          </span>
        ))}
        <span className="sheet-caption__meta">{placeOf(listing)}</span>
      </figcaption>
    </figure>
  )
}

/** One row: the listing it is about, then its candidates, best first. */
function Row({
  by,
  row,
  head,
  more,
  tileId,
  keysId,
  onOpen,
  onKey,
}: {
  by: By
  row: BoardRow
  head: ReactNode
  more: ReactNode
  tileId: (col: number) => string
  keysId: string
  onOpen: (col: number) => void
  onKey: (e: KeyboardEvent, col: number) => void
}) {
  const label =
    by === 'held'
      ? `Lost posts that might be the ${breedOf(row.head)} held now, best first`
      : `Candidates for the lost ${breedOf(row.head)}, best first`
  return (
    <li className="sheet-row">
      <div className="sheet-row__track">
        {head}
        <ol className="sheet-row__candidates" aria-label={label}>
          {row.candidates.map((c, col) => (
            <li key={`${c.lost.id}-${c.listing.id}`}>
              <Tile
                shown={by === 'held' ? c.lost : c.listing}
                candidate={c}
                id={tileId(col)}
                keysId={keysId}
                onOpen={() => onOpen(col)}
                onKey={(e) => onKey(e, col)}
              />
            </li>
          ))}
          {row.more > 0 && <li className="sheet-row__more">{more}</li>}
        </ol>
      </div>
    </li>
  )
}

/**
 * One candidate: its photo, kind, day, town and band, marked when it is on another site and with
 * its verdict once given. It opens the pair, and answers the sheet's keys. `shown` is the side of
 * the pair that is not the row's.
 */
function Tile({
  shown: listing,
  candidate: { pair, elsewhere, verdict },
  id,
  keysId,
  onOpen,
  onKey,
}: {
  shown: Listing
  candidate: Candidate
  id: string
  keysId: string
  onOpen: () => void
  onKey: (e: KeyboardEvent) => void
}) {
  return (
    <button
      type="button"
      id={id}
      className="sheet-tile"
      onClick={onOpen}
      onKeyDown={onKey}
      aria-keyshortcuts={TILE_KEYS}
      aria-describedby={keysId}
    >
      <span className="sheet-photo">
        <DogPhoto url={listing.photoUrls[0]} alt="" words={wordsOf(listing)} />
      </span>
      <span className="sheet-caption">
        <span className="sheet-caption__kind">
          <span className="visually-hidden">Open the pair with </span>
          {KIND_WORDS[listing.kind]}
        </span>
        <span className="sheet-caption__meta">{dayOf(listing)}</span>
        <span className="sheet-caption__meta">{placeOf(listing)}</span>
        <span className="sheet-caption__marks">
          <span className={`band band--${pair.band}`}>{BAND_WORDS[pair.band]}</span>
          {elsewhere && <span className="sheet-elsewhere">Another site</span>}
          {verdict !== null && <VerdictTag verdict={verdict.verdict} />}
        </span>
      </span>
    </button>
  )
}

/**
 * The open candidate, over the sheet: the two photos large, side by side, the reasons, both posts
 * and what you saw. The arrow keys move along the row and on to the next, N, M and L give a
 * verdict with the note, U takes it back, Escape closes, and focus stays in here until it does,
 * then goes back to the candidate's tile. In the note field, every key is the field's.
 */
function Viewer({
  by,
  rows,
  at,
  names,
  onMove,
  onClose,
  onJudge,
}: {
  by: By
  rows: BoardRow[]
  at: At
  names: Record<string, string>
  onMove: (to: At) => void
  onClose: () => void
  onJudge: (verdict: Verdict | null, note: string) => Promise<void>
}) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const pairId = useId()
  const row = rows[at.row] as BoardRow
  const { lost, listing, pair, elsewhere, verdict } = row.candidates[at.col] as Candidate
  const words = WORDS[by]
  // The row's side first: the lost post, or the dog held now.
  const [first, second] = by === 'held' ? [listing, lost] : [lost, listing]
  const before = step(rows, at, 'ArrowLeft')
  const after = step(rows, at, 'ArrowRight')
  // The note typed for this candidate, or its verdict's: moving on starts afresh.
  const here = `${lost.id}-${listing.id}`
  const [typed, setTyped] = useState<{ for: string; note: string } | null>(null)
  const note = typed?.for === here ? typed.note : (verdict?.note ?? '')

  useEffect(() => {
    panel.current?.focus()
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key === 'Tab') {
      keepFocusIn(e, panel.current)
      return
    }
    if (typing(e)) return
    const to = step(rows, at, e.key)
    if (to !== null) {
      e.preventDefault()
      onMove(to)
      return
    }
    const given = verdictOfKey(e)
    if (given === undefined) return
    e.preventDefault()
    void onJudge(given, note)
  }

  return (
    <div className="sheet-viewer">
      <div
        ref={panel}
        className="sheet-viewer__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-keyshortcuts={TILE_KEYS}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="sheet-viewer__head">
          <h2 id={titleId} className="sheet-viewer__title">
            {words.row} {at.row + 1} of {rows.length}, {words.candidate} {at.col + 1} of {row.candidates.length}
          </h2>
          <button type="button" className="text-button" onClick={onClose}>
            <Icon name="cross" size={16} />
            Close
          </button>
        </div>
        <p className="sheet-viewer__marks">
          <span className={`band band--${pair.band}`}>{BAND_WORDS[pair.band]}</span>
          {elsewhere && <span className="sheet-elsewhere">Another site</span>}
          <span className="sheet-viewer__what">
            Lost {dayOf(lost)}, {placeOf(lost)} · {KIND_WORDS[listing.kind].toLowerCase()} {dayOf(listing)},{' '}
            {placeOf(listing)}
          </span>
        </p>
        <PhotoPair
          key={here}
          id={pairId}
          note={NOT_AN_ID}
          sides={[
            { label: words.sides[0], urls: first.photoUrls, external: true, link: first.url },
            { label: words.sides[1], urls: second.photoUrls, external: true, link: second.url },
          ]}
        />
        <h3 className="sheet-viewer__reasons-title">Why they are paired</h3>
        <ul className="match__reasons" aria-label="Why they are paired">
          {pair.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="sheet-viewer__links">
          <PostLink href={first.url} words={`${words.sides[0]}, on ${names[first.sourceId] ?? first.sourceId}`} />
          <PostLink href={second.url} words={`${words.sides[1]}, on ${names[second.sourceId] ?? second.sourceId}`} />
        </p>
        <VerdictTools
          keys
          verdict={verdict}
          note={note}
          onNote={(n) => setTyped({ for: here, note: n })}
          onGive={(v, n) => onJudge(v, n)}
          onTakeBack={() => onJudge(null, '')}
        />
        {worthTelling(verdict) && <PairMessage key={here} lost={lost} listing={listing} reasons={pair.reasons} />}
        <div className="sheet-viewer__steps">
          <button
            type="button"
            className="button button--quiet button--small"
            disabled={before === null}
            onClick={() => before && onMove(before)}
          >
            <Icon name="chevronLeft" size={16} />
            Previous
          </button>
          <span className="sheet-viewer__hint">
            Arrow keys move along the row and to the next one. N, M and L give a verdict with the note, U takes it back.
            Escape closes.
          </span>
          <button
            type="button"
            className="button button--quiet button--small"
            disabled={after === null}
            onClick={() => after && onMove(after)}
          >
            Next
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}

function PostLink({ href, words }: { href: string; words: string }) {
  return (
    <a
      className="sheet-viewer__link"
      href={href}
      rel="noreferrer noopener"
      target="_blank"
      referrerPolicy="no-referrer"
    >
      {words}
      <span className="visually-hidden"> (opens in a new tab)</span>
      <Icon name="arrowOut" size={16} />
    </a>
  )
}

/** Tab and Shift+Tab go round the open panel's controls instead of leaving it. */
function keepFocusIn(e: KeyboardEvent, panel: HTMLElement | null) {
  if (panel === null) return
  const stops = [...panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])')]
  const first = stops[0]
  const last = stops.at(-1)
  if (first === undefined || last === undefined) return
  const active = document.activeElement
  if (e.shiftKey && (active === first || active === panel)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && active === last) {
    e.preventDefault()
    first.focus()
  }
}
