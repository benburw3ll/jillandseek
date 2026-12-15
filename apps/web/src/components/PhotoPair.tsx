import { useState } from 'react'
import { Icon } from './Icon.tsx'

// Two photos side by side (#93): the missing dog's beside a listing's, or a lost post's beside
// the other listing's. Words put a listing near the top, and a photo settles whether it is worth
// a trip, so the two are drawn at the same size, whole and never cropped, tinted or filtered: their
// colours are evidence. Nothing is saved or sent: each photo loads from where it already is, a
// listing's from its own source with no referrer, as on its card.

export type PhotoSide = {
  /** The plain label over the photo: "The missing dog", "This listing", "The lost post". */
  label: string
  /** The photos' addresses, in order. Empty when the side has none. */
  urls: readonly string[]
  /** Photos from another site load with no referrer. */
  external: boolean
  /** The original post, shown beside a photo that is missing or fails to load. */
  link?: string
}

/** The button that opens and closes a card's pair. */
export function ComparePhotos({ open, controls, onToggle }: { open: boolean; controls: string; onToggle: () => void }) {
  return (
    <p className="compare">
      <button
        type="button"
        className="button button--quiet button--small"
        aria-expanded={open}
        aria-controls={controls}
        onClick={onToggle}
      >
        <Icon name="frame" size={16} />
        {open ? 'Hide the photos' : 'Compare photos'}
      </button>
    </p>
  )
}

/** The two sides, and the standing note that a ranking is not an identification, in view with them. */
export function PhotoPair({ id, sides, note }: { id: string; sides: readonly [PhotoSide, PhotoSide]; note: string }) {
  return (
    <section id={id} className="photo-pair" aria-label="The two photos side by side">
      <div className="photo-pair__sides">
        {sides.map((side) => (
          <Side key={side.label} side={side} />
        ))}
      </div>
      <p className="standing-note photo-pair__note">
        <span className="standing-note__text">{note}</span>
      </p>
    </section>
  )
}

/** One side: its label, one photo at a time, and its own steps when it has several. */
function Side({ side }: { side: PhotoSide }) {
  const [at, setAt] = useState(0)
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set())
  const count = side.urls.length
  const url = side.urls[at]
  const failed = url !== undefined && broken.has(url)
  const whose = side.label.charAt(0).toLowerCase() + side.label.slice(1)
  const step = (by: number) => setAt((at + by + count) % count)
  return (
    <figure className="photo-pair__side">
      {/* The label alone over the photo, so the two frames start level on a narrow screen. */}
      <figcaption className="photo-pair__label">{side.label}</figcaption>
      <div className="photo-pair__frame">
        {url === undefined ? (
          <span className="photo-pair__none">No photo</span>
        ) : failed ? (
          <span className="photo-pair__none">This photo could not be loaded</span>
        ) : (
          <img
            key={url}
            src={url}
            alt={count > 1 ? `${side.label}, photo ${at + 1} of ${count}` : side.label}
            referrerPolicy={side.external ? 'no-referrer' : undefined}
            onError={() => setBroken((b) => new Set(b).add(url))}
          />
        )}
      </div>
      {count > 1 && (
        <div className="photo-pair__steps">
          <button type="button" className="photo-pair__step" onClick={() => step(-1)}>
            <Icon name="chevronLeft" size={18} />
            <span className="visually-hidden">Previous photo of {whose}</span>
          </button>
          <span className="photo-pair__count" aria-live="polite">
            {at + 1} of {count}
          </span>
          <button type="button" className="photo-pair__step" onClick={() => step(1)}>
            <Icon name="chevronRight" size={18} />
            <span className="visually-hidden">Next photo of {whose}</span>
          </button>
        </div>
      )}
      {(url === undefined || failed) && side.link !== undefined && (
        <a
          className="photo-pair__open"
          href={side.link}
          rel="noreferrer noopener"
          target="_blank"
          referrerPolicy="no-referrer"
        >
          {failed ? 'See the photo in the original post' : 'Open the original post'}
          <span className="visually-hidden"> (opens in a new tab)</span>
          <Icon name="arrowOut" size={16} />
        </a>
      )}
    </figure>
  )
}
