import {
  type Listing,
  onTwoSites,
  type PairBand,
  type PairedListings,
  type PairList,
  type Source,
  type Verdict,
} from '@jillandseek/core'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useSearch } from 'wouter'
import { fetchPairs, rerunPairs } from '../api/pairs.ts'
import { deletePost, markReunited } from '../api/posts.ts'
import { fetchSources } from '../api/sources.ts'
import { giveVerdict, takeBackVerdict } from '../api/verdicts.ts'
import { Icon } from '../components/Icon.tsx'
import { PairMessage } from '../components/PairMessage.tsx'
import { ComparePhotos, PhotoPair } from '../components/PhotoPair.tsx'
import { Switch } from '../components/Switch.tsx'
import { useLoad } from '../useLoad.ts'
import { isSavedPost, ListingCard } from './ListingCard.tsx'
import { useLostPostPhotoSort } from './PhotoSort.tsx'
import { usePairs, usePendingFocus, withVerdict } from './usePairs.ts'
import { Pager, VERDICT_WORDS, VerdictTools, worthTelling } from './Verdict.tsx'
import './sources-pages.css'
import './dog-page.css'
import './lost-posts.css'

// The Lost posts page (ADR-0008 point 6). Every lost post Jill and Seek holds is searched against
// the other listings by itself, and the likely pairs show here: each lost post once, with its
// pairs under it best first, and the lost posts ordered by their best pair. A pair is a ranking,
// never an identification (ADR-0001 point 3): each shows its band and reasons, never a score.
// A pair across two sites is marked, and a switch shows only those (#90). A post the owner saved
// (ADR-0009) can be marked reunited, which takes it off every search, or deleted. What the owner
// saw on comparing a pair is kept as its verdict (ADR-0012): a ruled-out pair leaves the list, and
// a switch shows it again with its note. Every lost post is reached a page at a time.

/** The dog page's words for the two bands a kept pair can have. */
const BAND_WORDS: Record<PairBand, string> = { strong: 'Strong', possible: 'Possible' }

/** The standing note, on the page and again beside each pair of photos. */
const NOT_AN_ID = 'A pair is a ranking, not an identification. Go and see the dog, in person.'

/** How many of a lost post's pairs show before its button shows the rest. */
const PAIRS_SHOWN = 3

/** Where the focus goes when what it was on leaves the page. */
const PAGE_HEADING = 'lost-posts-title'
const LIST_HEADING = 'lost-posts-list'
const lostHeadingId = (lostId: number) => `lost-post-${lostId}`
const verdictId = (lostId: number, listingId: number) => `verdict-${lostId}-${listingId}`

const when = (moment: string) => new Date(moment).toLocaleString()
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const wholeOf = (text: string | null) => (text !== null && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : null)

/** One lost post and its pairs, best first. */
type LostGroup = { lost: Listing; pairs: PairedListings[] }

/**
 * The answer's pairs, one group per lost post. The lost posts keep the order in which they first
 * appear and each one's pairs keep theirs, so an answer that is best first stays best first.
 */
function byLostPost(items: PairedListings[]): LostGroup[] {
  const groups = new Map<number, LostGroup>()
  for (const item of items) {
    const group = groups.get(item.lost.id)
    if (group === undefined) groups.set(item.lost.id, { lost: item.lost, pairs: [item] })
    else group.pairs.push(item)
  }
  return [...groups.values()]
}

const loadSources = (signal: AbortSignal) =>
  fetchSources(signal).then(
    (list) => list.items,
    (): Source[] | null => null, // the cards fall back to the source id
  )

/** What the page can do to a saved post; each answers the words for the page's status line. */
type PostAction = (listing: Listing, action: 'reunited' | 'delete') => Promise<void>

/** What the page does with a verdict given or, with null, taken back. */
type Judge = (item: PairedListings, verdict: Verdict | null, note?: string) => Promise<void>

/** How many lost posts are held, against how many listings, and what the last run did. */
function statusLine({ counts, lastRun }: PairList): string {
  const held = `${count(counts.lostPosts, 'lost post is', 'lost posts are')} searched against ${count(counts.others, 'other listing', 'other listings')}.`
  if (lastRun === null) return `${held} The search has not run yet.`
  return `${held} Last searched ${when(lastRun.ranAt)}: ${count(lastRun.compared, 'comparison', 'comparisons')}, ${count(lastRun.kept, 'pair', 'pairs')} kept.`
}

/** Whether a source of lost posts is read today, or null when the sources could not be loaded. */
function readsLostPosts(sources: Source[] | null): boolean | null {
  if (sources === null) return null
  return sources.some((s) => s.access === 'automatic' && s.status === 'active' && s.listingKinds.includes('lost'))
}

export function LostPosts() {
  const search = new URLSearchParams(useSearch())
  const page = wholeOf(search.get('page')) ?? 1
  // Add a post comes here with the lost post it saved (`?post=<id>`): that one is lit, in view, on its page.
  const savedId = wholeOf(search.get('post'))
  const paged = search.has('page')
  const [crossSite, setCrossSite] = useState(false)
  const [ruledOut, setRuledOut] = useState(false)
  // When the first page doesn't hold it, the page that does is asked for.
  const [findSaved, setFindSaved] = useState(false)
  const pairs = usePairs({ crossSite, ruledOut, page, post: findSaved && !paged ? savedId : null })
  const list = pairs.list
  useEffect(() => {
    if (savedId === null || list === null || findSaved || paged) return
    if (list.page.of > 1 && !list.items.some((i) => i.lost.id === savedId)) setFindSaved(true)
  }, [list, savedId, findSaved, paged])
  const sources = useLoad(loadSources)
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState('')
  const focusNext = usePendingFocus(pairs.list)

  // A new page opens at its list, not where the last one was left.
  const firstPage = useRef(page)
  useEffect(() => {
    if (page === firstPage.current) return
    firstPage.current = page
    focusNext([LIST_HEADING, PAGE_HEADING])
  }, [page, focusNext])

  const reload = () => pairs.show(() => fetchPairs(undefined, pairs.query()))

  const rerun = async () => {
    setRunning(true)
    setMessage('')
    try {
      const fresh = await rerunPairs()
      const q = pairs.query()
      const plain = !q.crossSite && !q.ruledOut && (q.page ?? 1) === 1 && !q.post
      await pairs.show(() => (plain ? Promise.resolve(fresh) : fetchPairs(undefined, pairs.query())))
      setMessage('The search ran again.')
    } catch {
      setMessage('The search could not run. Check that Jill and Seek is running.')
    } finally {
      setRunning(false)
    }
  }

  const act: PostAction = async (listing, action) => {
    setMessage('')
    // The focus goes to the next lost post's heading, or to its own when a pair under it went.
    const posts = byLostPost(pairs.list?.items ?? []).map((g) => g.lost.id)
    const own = posts.indexOf(listing.id)
    const home = (pairs.list?.items ?? []).find((i) => i.listing.id === listing.id)?.lost.id
    const from = own >= 0 ? own + 1 : Math.max(0, posts.indexOf(home ?? -1))
    try {
      if (action === 'reunited') await markReunited(listing.id)
      else await deletePost(listing.id)
    } catch {
      setMessage('The post could not be changed. Check that Jill and Seek is running.')
      return
    }
    focusNext([...posts.slice(from).map(lostHeadingId), LIST_HEADING, PAGE_HEADING])
    setMessage(
      action === 'reunited'
        ? 'Marked reunited. The post is off every search, and its pairs are gone.'
        : 'The saved post is deleted, with its pairs.',
    )
    try {
      if (!(await reload())) focusNext(null)
    } catch {
      focusNext(null)
    }
  }

  const judge: Judge = async (item, verdict, note = '') => {
    const keep = Boolean(pairs.query().ruledOut)
    try {
      let held = null
      if (verdict === null) await takeBackVerdict(item.lost.id, item.listing.id)
      else held = await giveVerdict(item.lost.id, item.listing.id, { verdict, note })
      if (held?.verdict === 'not-it' && !keep) {
        // The card leaves: the focus goes to the next pair's verdicts, or to its lost post.
        const ids = (pairs.list?.items ?? []).filter((i) => i.lost.id === item.lost.id).map((i) => i.listing.id)
        const at = ids.indexOf(item.listing.id)
        const near = [...ids.slice(at + 1), ...ids.slice(0, at).reverse()]
        focusNext([...near.map((id) => verdictId(item.lost.id, id)), lostHeadingId(item.lost.id), LIST_HEADING])
      }
      pairs.change((l) => withVerdict(l, item.lost.id, item.listing.id, held, keep))
      setMessage(
        held === null
          ? 'Taken back: the pair shows as not compared.'
          : held.verdict === 'not-it'
            ? keep
              ? 'Ruled out: not this dog.'
              : 'Ruled out: not this dog. It leaves the list; "Show ruled-out pairs" brings it back.'
            : `Kept as ${VERDICT_WORDS[held.verdict].toLowerCase()}.`,
      )
    } catch {
      setMessage('The verdict could not be saved. Check that Jill and Seek is running.')
    }
  }

  const ready = pairs.list !== null && sources.state !== 'loading'
  const shown = ready ? pairs.list : null
  const sourceList = sources.state === 'ready' ? sources.data : null
  const names: Record<string, string> = Object.fromEntries((sourceList ?? []).map((s) => [s.id, s.name]))
  const loadFailed =
    pairs.failed && pairs.list !== null ? 'The pairs could not be loaded. Check that Jill and Seek is running.' : ''

  return (
    <>
      <h1 data-kicker="Cross-check" id={PAGE_HEADING} tabIndex={-1}>
        Lost posts
      </h1>
      <p className="lead">
        By itself, after each sweep, Jill and Seek searches every lost-dog post it holds against its other listings.
        Each lost post shows here with its likely pairs under it, best first.
      </p>
      <p className="note">
        <Link href="/sheet">The contact sheet</Link> shows each photo beside its best candidates.
      </p>
      <p className="standing-note">
        <span className="standing-note__text">{NOT_AN_ID}</span>
      </p>
      <div className="lost-actions">
        <Link href="/lost-posts/add" className="button button--primary button--small">
          <Icon name="plus" size={16} />
          Add a post
        </Link>
        {shown !== null && (
          <>
            <Switch
              checked={crossSite}
              onChange={(on) => {
                setMessage('')
                setCrossSite(on)
              }}
            >
              Only pairs across two sites
            </Switch>
            <Switch
              checked={ruledOut}
              onChange={(on) => {
                setMessage('')
                setRuledOut(on)
              }}
            >
              Show ruled-out pairs
            </Switch>
          </>
        )}
      </div>

      {!ready && !(pairs.failed && pairs.list === null) && (
        <p aria-busy="true">Loading the lost posts and their pairs…</p>
      )}
      {pairs.failed && pairs.list === null && (
        <p role="alert">The lost posts could not be loaded. Check that Jill and Seek's server is running.</p>
      )}
      {shown !== null && (
        <>
          <div className="rerun">
            <span>{statusLine(shown)}</span>
            <button type="button" className="button button--quiet button--small" onClick={rerun} disabled={running}>
              <Icon name="again" size={16} />
              {running ? 'Searching…' : 'Search again'}
            </button>
          </div>
          <p className="status" role="status">
            {message || loadFailed}
          </p>

          {shown.items.length === 0 ? (
            <NoPairs list={shown} readsLost={readsLostPosts(sourceList)} crossSite={crossSite} />
          ) : (
            <Groups list={shown} names={names} crossSite={crossSite} act={act} judge={judge} savedId={savedId} />
          )}
          <Pager page={shown.page} path="/lost-posts" label="Pages of lost posts" />
        </>
      )}
    </>
  )
}

/** The page with no pair to show: no lost post held, or none with a likely pair. */
function NoPairs({ list, readsLost, crossSite }: { list: PairList; readsLost: boolean | null; crossSite: boolean }) {
  if (list.counts.lostPosts === 0) {
    return (
      <div className="empty">
        <p>No lost posts are held yet.</p>
        {readsLost === false && (
          <p>No source of lost-dog posts is read automatically today, so there is nothing to search.</p>
        )}
        {readsLost === true && <p>The sources read for lost-dog posts have none right now.</p>}
        <p>
          <Link href="/sources">The Sources page</Link> shows what each site said. A post you read on another site can
          be added by hand: <Link href="/lost-posts/add">add a post</Link>.
        </p>
      </div>
    )
  }
  if (crossSite) {
    return (
      <div className="empty">
        <p>No likely pair is across two sites right now.</p>
        <p>Turn off the switch to see the pairs on one site.</p>
      </div>
    )
  }
  return (
    <div className="empty">
      {list.lastRun === null ? (
        <p>
          The lost posts have not been searched yet. They are searched after the next sweep, or now with Search again.
        </p>
      ) : (
        <p>None of the lost posts has a likely pair right now. They are searched again after each sweep.</p>
      )}
      {list.verdicts.ruledOut > 0 && (
        <p>
          {count(list.verdicts.ruledOut, 'pair is', 'pairs are')} ruled out by eye: "Show ruled-out pairs" brings them
          back.
        </p>
      )}
    </div>
  )
}

/** The pairs one lost post at a time: what is held, then each lost post with its pairs under it. */
function Groups({
  list,
  names,
  crossSite,
  act,
  judge,
  savedId,
}: {
  list: PairList
  names: Record<string, string>
  crossSite: boolean
  act: PostAction
  judge: Judge
  savedId: number | null
}) {
  const groups = byLostPost(list.items)
  const { pairedLostPosts, pairs } = list.counts
  const shownHere = list.items.filter((i) => i.verdict?.verdict !== 'not-it').length
  return (
    <>
      <h2 className="section-title lost-groups-title" id={LIST_HEADING} tabIndex={-1}>
        Pairs by lost post
      </h2>
      <p className="note">
        {crossSite
          ? `Only the pairs across two sites show: ${count(shownHere, 'pair', 'pairs')} under ${count(groups.length, 'lost post', 'lost posts')}.`
          : `${count(pairedLostPosts, 'lost post has', 'lost posts have')} a likely pair, ${count(pairs, 'pair', 'pairs')} in all.`}
      </p>
      {list.verdicts.ruledOut > 0 && (
        <p className="note">{count(list.verdicts.ruledOut, 'pair is', 'pairs are')} ruled out by eye.</p>
      )}
      <ol className="lost-groups">
        {groups.map((group) => (
          <LostPostGroup
            key={group.lost.id}
            group={group}
            names={names}
            act={act}
            judge={judge}
            here={group.lost.id === savedId}
          />
        ))}
      </ol>
    </>
  )
}

/**
 * One lost post, drawn once, with its pairs under it best first. The first few show; a button
 * shows the rest, and the rest follow the button, so the keyboard reaches them next.
 */
function LostPostGroup({
  group: { lost, pairs: given },
  names,
  act,
  judge,
  here,
}: {
  group: LostGroup
  names: Record<string, string>
  act: PostAction
  judge: Judge
  /** The lost post Add a post has just saved: it is lit, and the page opens on it. */
  here: boolean
}) {
  const [open, setOpen] = useState(false)
  const frame = useRef<HTMLLIElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: it moves to the post once, when the page opens on it.
  useEffect(() => {
    if (!here) return
    frame.current?.scrollIntoView?.({ block: 'start' })
    frame.current?.focus()
  }, [])
  const restId = useId()
  const photoSort = useLostPostPhotoSort(lost.id)
  const pairs = photoSort.sorted(given, (p) => p.listing.id)
  const sourceName = (l: Listing) => names[l.sourceId] ?? l.sourceId
  const first = pairs.slice(0, PAIRS_SHOWN)
  const rest = pairs.slice(PAIRS_SHOWN)
  const others = rest.length === 1 ? 'the other pair' : `the other ${rest.length} pairs`
  const ruledOut = pairs.filter((p) => p.verdict?.verdict === 'not-it').length
  const card = (item: PairedListings) => (
    <PairCard
      key={item.listing.id}
      item={item}
      sourceName={sourceName(item.listing)}
      lost={lost}
      act={act}
      judge={judge}
    />
  )
  return (
    <li
      className={here ? 'lost-group lost-group--here' : 'lost-group'}
      ref={frame}
      tabIndex={here ? -1 : undefined}
      aria-label={here ? 'The lost post you saved, with its pairs' : undefined}
    >
      <h3 className="lost-group__head" id={lostHeadingId(lost.id)} tabIndex={-1}>
        <span className="lost-group__label">{here ? 'Lost post · just saved' : 'Lost post'}</span>{' '}
        <span className="lost-group__count">
          {count(pairs.length - ruledOut, 'likely pair', 'likely pairs')}
          {ruledOut > 0 && ` · ${ruledOut} ruled out`}
        </span>
      </h3>
      <div className="lost-group__body">
        <div className="lost-group__post">
          <ul className="lost-group__list">
            <ListingCard
              listing={lost}
              sourceName={sourceName(lost)}
              tools={isSavedPost(lost) ? <PostTools listing={lost} act={act} /> : undefined}
            />
          </ul>
        </div>
        <div className="lost-group__pairs">
          {photoSort.control}
          <ol
            className="lost-group__list"
            aria-label={photoSort.active ? 'Its likely pairs, closest photo first' : 'Its likely pairs, best first'}
          >
            {first.map(card)}
          </ol>
          {rest.length > 0 && (
            <>
              <p className="lost-group__more">
                <button
                  type="button"
                  className="text-button"
                  aria-expanded={open}
                  aria-controls={restId}
                  onClick={() => setOpen((o) => !o)}
                >
                  <Icon name="chevronDown" size={16} />
                  {open ? `Hide ${others}` : `Show ${others}`}
                </button>
              </p>
              {open && (
                <ol id={restId} className="lost-group__list" aria-label="Its other likely pairs">
                  {rest.map(card)}
                </ol>
              )}
            </>
          )}
        </div>
      </div>
    </li>
  )
}

/**
 * One pair under its lost post: the other listing, with the pair's band and why they are paired,
 * and what the owner saw when they compared them. With a photo on both sides, the lost post's
 * opens beside the other listing's (#93).
 */
function PairCard({
  item,
  sourceName,
  lost,
  act,
  judge,
}: {
  item: PairedListings
  sourceName: string
  lost: Listing
  act: PostAction
  judge: Judge
}) {
  const { pair, listing, verdict } = item
  const [comparing, setComparing] = useState(false)
  const pairId = useId()
  const canCompare = lost.photoUrls.length > 0 && listing.photoUrls.length > 0
  return (
    <ListingCard
      listing={listing}
      sourceName={sourceName}
      tools={isSavedPost(listing) ? <PostTools listing={listing} act={act} /> : undefined}
      below={
        canCompare && comparing ? (
          <PhotoPair
            id={pairId}
            note={NOT_AN_ID}
            sides={[
              { label: 'The lost post', urls: lost.photoUrls, external: true, link: lost.url },
              { label: 'This listing', urls: listing.photoUrls, external: true, link: listing.url },
            ]}
          />
        ) : null
      }
      band={
        <p className="match__band">
          <span className={`band band--${pair.band}`}>{BAND_WORDS[pair.band]}</span>
          {onTwoSites(lost.url, listing.url) && <span className="two-sites">Two sites</span>}
        </p>
      }
    >
      <ul className="match__reasons" aria-label="Why they are paired">
        {pair.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {canCompare && <ComparePhotos open={comparing} controls={pairId} onToggle={() => setComparing((c) => !c)} />}
      <VerdictTools
        id={verdictId(lost.id, listing.id)}
        verdict={verdict}
        onGive={(v, note) => judge(item, v, note)}
        onTakeBack={() => judge(item, null)}
      />
      {worthTelling(verdict) && <PairMessage lost={lost} listing={listing} reasons={pair.reasons} />}
    </ListingCard>
  )
}

/**
 * A saved post's buttons, in its card's one row of tools: mark it reunited, or delete it after a
 * second press that says what goes with it.
 */
function PostTools({ listing, act }: { listing: Listing; act: PostAction }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async (action: 'reunited' | 'delete') => {
    setBusy(true)
    await act(listing, action)
    setBusy(false)
    setAsking(false)
  }
  // Each card has these two, so each button's name says which post it is for.
  const which = listing.kind === 'lost' ? 'this lost post' : 'this saved post'
  if (asking) {
    return (
      <span className="listing-card__confirm">
        Delete it, with its pairs?
        <button
          type="button"
          className="text-button text-button--danger"
          onClick={() => run('delete')}
          disabled={busy}
          aria-label={`Delete ${which}`}
        >
          Delete
        </button>
        <button type="button" className="text-button" onClick={() => setAsking(false)} disabled={busy}>
          Keep it
        </button>
      </span>
    )
  }
  return (
    <>
      <button
        type="button"
        className="text-button"
        onClick={() => run('reunited')}
        disabled={busy}
        aria-label={`Mark reunited ${which}`}
      >
        <Icon name="check" size={16} />
        Mark reunited
      </button>
      <button
        type="button"
        className="text-button text-button--danger"
        onClick={() => setAsking(true)}
        disabled={busy}
        aria-label={`Delete ${which}`}
      >
        <Icon name="cross" size={16} />
        Delete
      </button>
    </>
  )
}
