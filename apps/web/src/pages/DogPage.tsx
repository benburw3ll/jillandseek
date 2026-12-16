import type { Band, Dog, Listing, Match, Source } from '@jillandseek/core'
import { useEffect, useId, useState } from 'react'
import { Link } from 'wouter'
import { fetchDog, photoUrl, updateDog } from '../api/dogs.ts'
import { type DogMatches, fetchMatches, rerunMatches } from '../api/matches.ts'
import { fetchSources } from '../api/sources.ts'
import { dayOf } from '../components/days.ts'
import { Icon } from '../components/Icon.tsx'
import { ComparePhotos, PhotoPair } from '../components/PhotoPair.tsx'
import { useLoad } from '../useLoad.ts'
import { ListingCard } from './ListingCard.tsx'
import { useDogPhotoSort } from './PhotoSort.tsx'
import { TownNote } from './TownNote.tsx'
import './sources-pages.css'
import './dog-page.css'

// The dog page (#20): one dog, every listing ranked against it, and why each one is there. A
// match is a ranking, never an identification (ADR-0001 point 3): each card shows a band and
// its reasons, never a score or a percent. Set-aside listings stay on the page, collapsed.

const BAND_WORDS: Record<Band, string> = { strong: 'Strong', possible: 'Possible', weak: 'Weak' }

/** The standing note, on the page and again beside each pair of photos. */
const NOT_AN_ID = 'A ranking is not an identification. Go and see any dog that might be yours, in person.'

// The day on this computer's clock, where the form took it. The stored moment's first ten
// characters are UTC's day, which is already the next one for an evening in Minnesota.
const day = (moment: string) => dayOf(new Date(moment))
const when = (moment: string) => new Date(moment).toLocaleString()

/** The browser keeps the owner's last visit to each dog's page, and nothing else. */
const visitKey = (id: number) => `jillandseek:dog-visit:${id}`
function readVisit(id: number): string | null {
  try {
    return window.localStorage.getItem(visitKey(id))
  } catch {
    return null
  }
}
function writeVisit(id: number, at: string): void {
  try {
    window.localStorage.setItem(visitKey(id), at)
  } catch {
    // A browser that keeps nothing shows no "new" markers.
  }
}

/** The registry is null when it could not be loaded: the cards then fall back to the source id. */
type Data = { dog: Dog; matches: DogMatches; sources: Source[] | null }

async function loadAll(id: number, signal: AbortSignal): Promise<Data> {
  const [dog, matches, sources] = await Promise.all([
    fetchDog(id, signal),
    fetchMatches(id, signal),
    fetchSources(signal).then(
      (list) => list.items,
      () => null,
    ),
  ])
  return { dog, matches, sources }
}

function MatchCard({
  match,
  listing,
  sourceName,
  isNew,
  dogPhotos,
}: {
  match: Match
  listing: Listing
  sourceName: string
  isNew: boolean
  /** The missing dog's photos, on this site. */
  dogPhotos: readonly string[]
}) {
  // A strong or possible match with a photo on both sides can open the two side by side (#93).
  const [comparing, setComparing] = useState(false)
  const pairId = useId()
  const canCompare = match.band !== 'weak' && dogPhotos.length > 0 && listing.photoUrls.length > 0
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
              { label: 'The missing dog', urls: dogPhotos, external: false },
              { label: 'This listing', urls: listing.photoUrls, external: true, link: listing.url },
            ]}
          />
        ) : null
      }
      band={
        <p className="match__band">
          {isNew && <span className="match__new">New since your last visit</span>}
          <span className={`band band--${match.band}`}>{BAND_WORDS[match.band]}</span>
        </p>
      }
    >
      <ul className="match__reasons" aria-label="Why it is here">
        {match.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {canCompare && <ComparePhotos open={comparing} controls={pairId} onToggle={() => setComparing((c) => !c)} />}
    </ListingCard>
  )
}

/** One dog's page: the dog, and every listing ranked against it. */
export function DogPage({ id }: { id: number }) {
  return <DogResults id={id} />
}

/**
 * A dog and its ranked listings. The dog page shows it under the page's own heading; the home
 * screen shows the same thing under the search (`embedded`), one heading level down.
 */
export function DogResults({ id, embedded = false }: { id: number; embedded?: boolean }) {
  const Title = embedded ? 'h2' : 'h1'
  const Section = embedded ? 'h3' : 'h2'
  const load = useLoad((signal) => loadAll(id, signal))
  const [dog, setDog] = useState<Dog | null>(null)
  const [matches, setMatches] = useState<DogMatches | null>(null)
  const [message, setMessage] = useState('')
  const [running, setRunning] = useState(false)
  // The visit before this one, read once; this visit is kept for next time.
  const [lastVisit] = useState(() => readVisit(id))
  useEffect(() => writeVisit(id, new Date().toISOString()), [id])

  const data = load.state === 'ready' ? load.data : null
  const shownDog = dog ?? data?.dog ?? null
  const shown = matches ?? data?.matches ?? null
  const photoSort = useDogPhotoSort(id, shown?.ranAt)
  const sources = data?.sources ?? null
  const names: Record<string, string> = Object.fromEntries((sources ?? []).map((s) => [s.id, s.name]))

  const rerun = async () => {
    setRunning(true)
    try {
      setMatches(await rerunMatches(id))
      setMessage('Matching ran again.')
    } catch {
      setMessage('Matching could not run. Check that Jill and Seek is running.')
    } finally {
      setRunning(false)
    }
  }

  const mark = async (status: Dog['status']) => {
    try {
      setDog(await updateDog(id, { status }))
      setMessage(status === 'found' ? 'Marked found.' : 'Marked missing again.')
      // Saving a missing dog re-runs matching on the server: show what it found.
      if (status === 'missing') setMatches(await fetchMatches(id))
    } catch {
      setMessage('That could not be saved. Check that Jill and Seek is running.')
    }
  }

  if (load.state === 'loading') return <p aria-busy="true">Loading the dog and its listings…</p>
  if (load.state === 'error' || shownDog === null || shown === null) {
    return (
      <>
        <Title>A missing dog</Title>
        <p role="alert">This dog and its listings could not be loaded. Check that Jill and Seek's server is running.</p>
        {!embedded && (
          <p>
            <Link href="/">Back to the search and your dogs</Link>
          </p>
        )}
      </>
    )
  }

  const name = shownDog.label ?? `Dog ${shownDog.id}`
  const t = shownDog.traits
  const traits = [t.breeds.join(', '), t.colors.join(', '), t.size, t.sex, t.age].filter((v) => v && v !== 'unknown')
  const ranked = photoSort.sorted(
    shown.items.filter((i) => i.match.setAsideReason === null),
    (i) => i.listing.id,
  )
  const setAside = shown.items.filter((i) => i.match.setAsideReason !== null)
  const isNew = (l: Listing) => lastVisit !== null && l.firstSeenAt > lastVisit
  const dogPhotos = shownDog.photos.map((p) => photoUrl(shownDog.id, p))

  return (
    <>
      <Title data-kicker={embedded ? undefined : 'Tracking'}>{embedded ? `Listings for ${name}` : name}</Title>
      <section className="dog-summary" aria-label="The dog">
        {/* On the home screen the photo is already in the form above. */}
        {!embedded && shownDog.photos[0] !== undefined && (
          <img className="dog-summary__photo" src={photoUrl(shownDog.id, shownDog.photos[0])} alt="" />
        )}
        <div className="dog-summary__what">
          <p className="dog-summary__line">
            <strong className={shownDog.status === 'found' ? 'tag tag--solid' : 'tag'}>
              {shownDog.status === 'found' ? 'Found' : 'Missing'}
            </strong>{' '}
            <span>
              last seen in {shownDog.lastSeenTown}, {day(shownDog.lastSeenAt)}
            </span>
          </p>
          {traits.length > 0 && <p className="dog-summary__traits">{traits.join(' · ')}</p>}
        </div>
        <p className="dog-summary__actions">
          <Link href={`/find/${shownDog.id}`} className="text-button">
            Edit<span className="visually-hidden"> {name}</span>
          </Link>
          {shownDog.status === 'missing' ? (
            <button type="button" className="button button--quiet button--small" onClick={() => mark('found')}>
              Mark found
            </button>
          ) : (
            <button type="button" className="button button--quiet button--small" onClick={() => mark('missing')}>
              Mark missing again
            </button>
          )}
        </p>
      </section>

      <p className="standing-note">
        <span className="standing-note__text">{NOT_AN_ID}</span>
      </p>

      <div className="rerun">
        <span>{shown.ranAt !== null ? `Matching last ran ${when(shown.ranAt)}` : 'Matching has not run yet'}</span>
        <button type="button" className="button button--quiet button--small" onClick={rerun} disabled={running}>
          <Icon name="again" size={16} />
          {running ? 'Running…' : 'Re-run matching now'}
        </button>
      </div>
      <p className="status" role="status">
        {message}
      </p>

      {shown.items.length === 0 ? (
        <div className="empty">
          <p>No listings yet. The sweep runs every 30 minutes.</p>
        </div>
      ) : (
        <>
          <Section className="section-title">Ranked listings ({ranked.length})</Section>
          <TownNote dog={shownDog} listings={shown.items.map((i) => i.listing)} sources={sources} />
          {photoSort.control}
          {ranked.length === 0 ? (
            <p>Every listing so far is set aside below.</p>
          ) : (
            <ol className="listing-cards">
              {ranked.map(({ match, listing }) => (
                <MatchCard
                  key={listing.id}
                  match={match}
                  listing={listing}
                  sourceName={names[listing.sourceId] ?? listing.sourceId}
                  isNew={isNew(listing)}
                  dogPhotos={dogPhotos}
                />
              ))}
            </ol>
          )}
          {setAside.length > 0 && (
            <details className="set-aside">
              <summary>Set aside ({setAside.length}): each has a hard contradiction, and is still shown here</summary>
              <ol className="listing-cards">
                {setAside.map(({ match, listing }) => (
                  <MatchCard
                    key={listing.id}
                    match={match}
                    listing={listing}
                    sourceName={names[listing.sourceId] ?? listing.sourceId}
                    isNew={isNew(listing)}
                    dogPhotos={dogPhotos}
                  />
                ))}
              </ol>
            </details>
          )}
        </>
      )}
    </>
  )
}
