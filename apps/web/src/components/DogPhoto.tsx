import { useState } from 'react'
import { Icon } from './Icon.tsx'
import './dog-photo.css'

// A dog's photo, loaded from where it already is with no referrer (ADR-0003 point 4), and never
// tinted or filtered: its colours are evidence. With no photo, or one that doesn't load, a plain
// drawn stand-in takes its place with the words that are known (#99), never the browser's
// broken-image mark.

/** The drawn stand-in: a frame mark, what happened, and the words that are known. */
export function PhotoPlaceholder({
  state,
  words,
  className,
}: {
  state: 'none' | 'failed'
  /** What is known of the dog, such as its breed and colour words. Empty ones are left out. */
  words: readonly string[]
  className?: string
}) {
  const known = words.filter((w) => w.trim() !== '')
  return (
    <span className={className === undefined ? 'photo-placeholder' : `photo-placeholder ${className}`}>
      <Icon name="frame" size={22} />
      <span className="photo-placeholder__state">{state === 'none' ? 'No photo' : 'Photo did not load'}</span>
      {known.length > 0 && <span className="photo-placeholder__words">{known.join(' · ')}</span>}
    </span>
  )
}

/**
 * A dog's first photo, or the stand-in. `loading` is lazy unless said otherwise, so a long page
 * loads its photos as they come into view. `placeholderClassName` sizes the stand-in where the
 * photo's own size comes from the image (a listing card's square, say).
 */
export function DogPhoto({
  url,
  alt,
  words,
  loading = 'lazy',
  width,
  height,
  placeholderClassName,
}: {
  url: string | undefined
  alt: string
  words: readonly string[]
  loading?: 'lazy' | 'eager'
  width?: number
  height?: number
  placeholderClassName?: string
}) {
  const [failed, setFailed] = useState<string | null>(null)
  if (url === undefined) return <PhotoPlaceholder state="none" words={words} className={placeholderClassName} />
  if (failed === url) return <PhotoPlaceholder state="failed" words={words} className={placeholderClassName} />
  return (
    <img
      src={url}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      width={width}
      height={height}
      onError={() => setFailed(url)}
    />
  )
}
