import type { Listing, PairBand, PairedListings, PairList, Source } from '@jillandseek/core'
import { useId, useState } from 'react'
import { Link } from 'wouter'
import { fetchPairs, rerunPairs } from '../api/pairs.ts'
import { fetchSources } from '../api/sources.ts'
import { Icon } from '../components/Icon.tsx'
import { ComparePhotos, PhotoPair } from '../components/PhotoPair.tsx'
import { useLoad } from '../useLoad.ts'
import { ListingCard } from './ListingCard.tsx'
import './sources-pages.css'
import './dog-page.css'
import './lost-posts.css'

// The Lost posts page (ADR-0008 point 6). Every lost post Jill and Seek holds is searched against
// the other listings by itself, and the likely pairs show here: each lost post once, with its
// pairs under it best first, and the lost posts ordered by their best pair. A pair is a ranking,
// never an identification (ADR-0001 point 3): each shows its band and reasons, never a score.

/** The dog page's words for the two bands a kept pair can have. */
const BAND_WORDS: Record<PairBand, string> = { strong: 'Strong', possible: 'Possible' }

/** The standing note, on the page and again beside each pair of photos. */
const NOT_AN_ID = 'A pair is a ranking, not an identification. Go and see the dog, in person.'

/** How many of a lost post's pairs show before its button shows the rest. */
const PAIRS_SHOWN = 3

const when = (moment: string) => new Date(moment).toLocaleString()
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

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

type Data = { pairs: PairList; sources: Source[] | null }

async function loadAll(signal: AbortSignal): Promise<Data> {
  const [pairs, sources] = await Promise.all([
    fetchPairs(signal),
    fetchSources(signal).then(
      (list) => list.items,
      () => null, // the cards fall back to the source id
    ),
  ])
  return { pairs, sources }
}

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
  const load = useLoad(loadAll)
  const [fresh, setFresh] = useState<PairList | null>(null)
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState('')

  const rerun = async () => {
    setRunning(true)
    setMessage('')
    try {
      setFresh(await rerunPairs())
      setMessage('The search ran again.')
    } catch {
      setMessage('The search could not run. Check that Jill and Seek is running.')
    } finally {
      setRunning(false)
    }
  }

  const data = load.state === 'ready' ? load.data : null
  const shown = fresh ?? data?.pairs ?? null
  const sources = data?.sources ?? null
  const names: Record<string, string> = Object.fromEntries((sources ?? []).map((s) => [s.id, s.name]))

  return (
    <>
      <h1 data-kicker="Cross-check">Lost posts</h1>
      <p className="lead">
        By itself, after each sweep, Jill and Seek searches every lost-dog post it holds against its other listings.
        Each lost post shows here with its likely pairs under it, best first.
      </p>
      <p className="standing-note">
        <span className="standing-note__text">{NOT_AN_ID}</span>
      </p>

      {load.state === 'loading' && <p aria-busy="true">Loading the lost posts and their pairs…</p>}
      {load.state === 'error' && (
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
            {message}
          </p>

          {shown.items.length === 0 ? (
            <NoPairs list={shown} readsLost={readsLostPosts(sources)} />
          ) : (
            <Groups list={shown} names={names} />
          )}
        </>
      )}
    </>
  )
}

/** The page with no pair to show: no lost post held, or none with a likely pair. */
function NoPairs({ list, readsLost }: { list: PairList; readsLost: boolean | null }) {
  if (list.counts.lostPosts === 0) {
    return (
      <div className="empty">
        <p>No lost posts are held yet.</p>
        {readsLost === false && (
          <p>No source of lost-dog posts is read automatically today, so there is nothing to search.</p>
        )}
        {readsLost === true && <p>The sources read for lost-dog posts have none right now.</p>}
        <p>
          <Link href="/sources">The Sources page</Link> shows what each site said.
        </p>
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
    </div>
  )
}

/** The pairs one lost post at a time: what is held, then each lost post with its pairs under it. */
function Groups({ list, names }: { list: PairList; names: Record<string, string> }) {
  const groups = byLostPost(list.items)
  const { pairedLostPosts, pairs } = list.counts
  return (
    <>
      <h2 className="section-title">Pairs by lost post</h2>
      <p className="note">
        {count(pairedLostPosts, 'lost post has', 'lost posts have')} a likely pair, {count(pairs, 'pair', 'pairs')} in
        all.
      </p>
      {groups.length < pairedLostPosts && (
        <p className="note">
          Only the {count(groups.length, 'lost post', 'lost posts')} with the best pairs{' '}
          {groups.length === 1 ? 'is' : 'are'} shown, each with all its pairs.
        </p>
      )}
      <ol className="lost-groups">
        {groups.map((group) => (
          <LostPostGroup key={group.lost.id} group={group} names={names} />
        ))}
      </ol>
    </>
  )
}

/**
 * One lost post, drawn once, with its pairs under it best first. The first few show; a button
 * shows the rest, and the rest follow the button, so the keyboard reaches them next.
 */
function LostPostGroup({ group: { lost, pairs }, names }: { group: LostGroup; names: Record<string, string> }) {
  const [open, setOpen] = useState(false)
  const restId = useId()
  const sourceName = (l: Listing) => names[l.sourceId] ?? l.sourceId
  const first = pairs.slice(0, PAIRS_SHOWN)
  const rest = pairs.slice(PAIRS_SHOWN)
  const others = rest.length === 1 ? 'the other pair' : `the other ${rest.length} pairs`
  return (
    <li className="lost-group">
      <p className="lost-group__head">
        <span className="lost-group__label">Lost post</span>
        <span className="lost-group__count">{count(pairs.length, 'likely pair', 'likely pairs')}</span>
      </p>
      <div className="lost-group__body">
        <div className="lost-group__post">
          <ul className="lost-group__list">
            <ListingCard listing={lost} sourceName={sourceName(lost)} />
          </ul>
        </div>
        <div className="lost-group__pairs">
          <ol className="lost-group__list" aria-label="Its likely pairs, best first">
            {first.map((item) => (
              <PairCard key={item.listing.id} item={item} sourceName={sourceName(item.listing)} lost={lost} />
            ))}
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
                  {rest.map((item) => (
                    <PairCard key={item.listing.id} item={item} sourceName={sourceName(item.listing)} lost={lost} />
                  ))}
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
 * One pair under its lost post: the other listing, with the pair's band and why they are paired.
 * With a photo on both sides, the lost post's opens beside the other listing's (#93).
 */
function PairCard({
  item: { pair, listing },
  sourceName,
  lost,
}: {
  item: PairedListings
  sourceName: string
  lost: Listing
}) {
  const [comparing, setComparing] = useState(false)
  const pairId = useId()
  const canCompare = lost.photoUrls.length > 0 && listing.photoUrls.length > 0
  return (
    <ListingCard
      listing={listing}
      sourceName={sourceName}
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
        </p>
      }
    >
      <ul className="match__reasons" aria-label="Why they are paired">
        {pair.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {canCompare && <ComparePhotos open={comparing} controls={pairId} onToggle={() => setComparing((c) => !c)} />}
    </ListingCard>
  )
}
