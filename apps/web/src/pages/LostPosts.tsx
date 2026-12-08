import {
  type Listing,
  MAX_PAIRS_LISTED,
  type PairBand,
  type PairedListings,
  type PairList,
  type Source,
} from '@jillandseek/core'
import { useState } from 'react'
import { Link } from 'wouter'
import { fetchPairs, rerunPairs } from '../api/pairs.ts'
import { fetchSources } from '../api/sources.ts'
import { Icon } from '../components/Icon.tsx'
import { useLoad } from '../useLoad.ts'
import { ListingCard } from './ListingCard.tsx'
import './sources-pages.css'
import './dog-page.css'
import './lost-posts.css'

// The Lost posts page (ADR-0008 point 6). Every lost post Jill and Seek holds is searched against
// the other listings by itself, and the likely pairs show here, best first. A pair is a ranking,
// never an identification (ADR-0001 point 3): each shows its band and reasons, never a score.

/** The dog page's words for the two bands a kept pair can have. */
const BAND_WORDS: Record<PairBand, string> = { strong: 'Strong', possible: 'Possible' }

const when = (moment: string) => new Date(moment).toLocaleString()
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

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
        By itself, after each sweep, Jill and Seek searches every lost-dog post it holds against its other listings. The
        likely pairs show here, best first.
      </p>
      <p className="standing-note">
        <span className="standing-note__text">
          A pair is a ranking, not an identification. Go and see the dog, in person.
        </span>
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
            <>
              <h2 className="section-title">Pairs ({shown.counts.pairs})</h2>
              {shown.items.length >= MAX_PAIRS_LISTED && (
                <p className="note">Only the first {MAX_PAIRS_LISTED} pairs are shown, best first.</p>
              )}
              <ol className="pairs">
                {shown.items.map((item) => (
                  <PairCard key={`${item.pair.lostListingId}-${item.pair.listingId}`} item={item} names={names} />
                ))}
              </ol>
            </>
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

/** One pair: its band, the lost post and the other listing side by side, and why they are paired. */
function PairCard({ item: { pair, lost, listing }, names }: { item: PairedListings; names: Record<string, string> }) {
  const sourceName = (l: Listing) => names[l.sourceId] ?? l.sourceId
  return (
    <li className="pair">
      <p className="match__band pair__band">
        <span className={`band band--${pair.band}`}>{BAND_WORDS[pair.band]}</span>
      </p>
      <div className="pair__listings">
        <div className="pair__side">
          <p className="pair__label">Lost post</p>
          <ul className="pair__card">
            <ListingCard listing={lost} sourceName={sourceName(lost)} />
          </ul>
        </div>
        <div className="pair__side">
          <p className="pair__label">Listing</p>
          <ul className="pair__card">
            <ListingCard listing={listing} sourceName={sourceName(listing)} />
          </ul>
        </div>
      </div>
      <ul className="match__reasons" aria-label="Why they are paired">
        {pair.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </li>
  )
}
