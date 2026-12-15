import type { Listing } from '@jillandseek/core'
import type { ReactNode } from 'react'
import { Icon } from '../components/Icon.tsx'

export const KIND_WORDS: Record<Listing['kind'], string> = {
  'shelter-stray': 'Shelter stray',
  found: 'Found',
  lost: 'Lost',
  sighting: 'Sighting',
  unknown: 'Unknown kind',
}

const day = (moment: string) => moment.slice(0, 10)
const known = (value: string) => (value === 'unknown' ? null : value)

/**
 * One listing: its photo from the source, what it says, where and when, and the original post.
 * The breed words are its heading, since a listing has no name. `band` sits on the top line,
 * across from the kind, and `children` go under the heading: the dog page puts a match's band
 * and its reasons there. `below` runs the card's whole width under both: a pair of photos (#93).
 */
export function ListingCard({
  listing: l,
  sourceName,
  band,
  children,
  below,
}: {
  listing: Listing
  sourceName: string
  band?: ReactNode
  children?: ReactNode
  below?: ReactNode
}) {
  const photo = l.photoUrls[0]
  // The post's own words come first. The town follows only when they don't already name it.
  const town = l.town !== null && (l.placeText ?? '').toLowerCase().includes(l.town.toLowerCase()) ? null : l.town
  const place = [l.placeText, town, l.county && `${l.county} County`].filter(Boolean)
  const traits = [known(l.traits.size), known(l.traits.sex), known(l.traits.age)].filter(Boolean)
  return (
    <li className={`listing-card${l.goneAt !== null ? ' listing-card--gone' : ''}`}>
      <div className="listing-card__photo">
        {photo ? (
          <img src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" width="160" height="160" />
        ) : (
          <span className="listing-card__no-photo">No photo</span>
        )}
      </div>
      <div className="listing-card__body">
        <div className="listing-card__top">
          <p className="listing-card__kind">
            <strong>{KIND_WORDS[l.kind]}</strong>
            {l.goneAt !== null && <span className="listing-card__gone">gone since {day(l.goneAt)}</span>}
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
          <dd>
            {l.postedAt !== null ? `Posted ${day(l.postedAt)}` : 'Posting date not given'} · first seen{' '}
            {day(l.firstSeenAt)}
          </dd>
        </dl>
        <p className="listing-card__source">
          <span className="listing-card__from">{sourceName}</span>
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
