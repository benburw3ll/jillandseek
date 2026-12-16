import { type Listing, SAVED_POSTS_SOURCE, siteOf } from '@jillandseek/core'
import { type ReactNode, useId, useState } from 'react'
import { DogPhoto } from '../components/DogPhoto.tsx'
import { Icon } from '../components/Icon.tsx'
import './ListingCard.css'

export const KIND_WORDS: Record<Listing['kind'], string> = {
  'shelter-stray': 'Shelter stray',
  found: 'Found',
  lost: 'Lost',
  sighting: 'Sighting',
  unknown: 'Unknown kind',
}

const day = (moment: string) => moment.slice(0, 10)
const known = (value: string) => (value === 'unknown' ? null : value)

/** Whether a listing is a post the owner pasted in or a look saved (ADR-0009). */
export const isSavedPost = (l: Listing) => l.sourceId === SAVED_POSTS_SOURCE

/**
 * One listing: its photo from the source, what it says, where and when, and the original post.
 * The breed words are its heading, since a listing has no name. `band` sits on the top line,
 * across from the kind, and `children` go under the heading: the dog page puts a match's band
 * and its reasons there. `below` runs the card's whole width under both: a pair of photos (#93).
 * A saved post can open its words, and `tools` (its buttons) share that one row.
 */
export function ListingCard({
  listing: l,
  sourceName,
  band,
  children,
  below,
  tools,
}: {
  listing: Listing
  sourceName: string
  band?: ReactNode
  children?: ReactNode
  below?: ReactNode
  tools?: ReactNode
}) {
  const [reading, setReading] = useState(false)
  const wordsId = useId()
  const saved = isSavedPost(l)
  const site = siteOf(l.url)
  // The post's own words come first. The town follows only when they don't already name it.
  const town = l.town !== null && (l.placeText ?? '').toLowerCase().includes(l.town.toLowerCase()) ? null : l.town
  const place = [l.placeText, town, l.county && `${l.county} County`].filter(Boolean)
  const traits = [known(l.traits.size), known(l.traits.sex), known(l.traits.age)].filter(Boolean)
  const reunited = l.reunitedAt ?? null
  // A pound's dog on its adoptable list can go to a new home: the line says so (#102).
  const adoptable = l.goneAt === null ? (l.adoptable ?? null) : null
  // A saved post's words hold what the saver read from it; another listing's stay at its source.
  const words = saved ? l.text : null
  // A saved post is dated by the day it was lost or found, and is as fresh as its last look.
  const when = saved
    ? `${l.postedAt !== null ? `Dated ${day(l.postedAt)}` : 'Date not given'} · last looked at ${day(l.lastSeenAt)}`
    : `${l.postedAt !== null ? `Posted ${day(l.postedAt)}` : 'Posting date not given'} · first seen ${day(l.firstSeenAt)}`
  return (
    <li className={`listing-card${l.goneAt !== null || reunited !== null ? ' listing-card--gone' : ''}`}>
      <div className="listing-card__photo">
        {/* A missing photo, or one that doesn't load, is the drawn stand-in with what is known (#99). */}
        <DogPhoto
          url={l.photoUrls[0]}
          alt=""
          words={[l.traits.breeds.join(', '), l.traits.colors.join(', ')]}
          width={160}
          height={160}
          placeholderClassName="listing-card__no-photo"
        />
      </div>
      <div className="listing-card__body">
        <div className="listing-card__top">
          <p className="listing-card__kind">
            <strong>{KIND_WORDS[l.kind]}</strong>
            {l.goneAt !== null && <span className="listing-card__gone">gone since {day(l.goneAt)}</span>}
            {reunited !== null && <span className="listing-card__gone">reunited {day(reunited)}</span>}
          </p>
          {band}
        </div>
        <p className="listing-card__title">
          <span className="visually-hidden">Breed: </span>
          {l.traits.breeds.length > 0 ? l.traits.breeds.join(', ') : 'Breed not given'}
        </p>
        {children}
        <dl className="listing-card__facts">
          <dt>Colour</dt>
          <dd>{l.traits.colors.length > 0 ? l.traits.colors.join(', ') : 'Not given'}</dd>
          <dt>Size, sex, age</dt>
          <dd>{traits.length > 0 ? traits.join(', ') : 'Not given'}</dd>
          <dt>Place</dt>
          <dd>{place.length > 0 ? place.join(' · ') : 'Not given'}</dd>
          <dt>Date</dt>
          <dd>{when}</dd>
        </dl>
        {adoptable !== null && (
          <p className="listing-card__adoptable">
            On the adoptable list since {day(adoptable.since)}:{' '}
            {adoptable.pending ? 'an adopter is waiting.' : 'an adopter may be waiting.'} Go and see the dog soon, in
            person.
          </p>
        )}
        {(words !== null || tools !== undefined) && (
          <div className="listing-card__tools">
            {words !== null && (
              <button
                type="button"
                className="text-button listing-card__read"
                aria-expanded={reading}
                aria-controls={wordsId}
                onClick={() => setReading((r) => !r)}
              >
                <Icon name="chevronDown" size={16} />
                {reading ? "Hide the post's words" : "The post's words"}
              </button>
            )}
            {tools}
          </div>
        )}
        {words !== null && reading && (
          <p id={wordsId} className="listing-card__words">
            {words}
          </p>
        )}
        <p className="listing-card__source">
          <span className="listing-card__origin">
            <span className="listing-card__from">{sourceName}</span>
            {site !== null && <span className="listing-card__site">{site}</span>}
          </span>
          <a
            className="listing-card__open"
            href={l.url}
            rel="noreferrer noopener"
            target="_blank"
            referrerPolicy="no-referrer"
          >
            Open the original post<span className="visually-hidden"> (opens in a new tab)</span>
            <Icon name="arrowOut" size={16} />
          </a>
        </p>
      </div>
      {below}
    </li>
  )
}
