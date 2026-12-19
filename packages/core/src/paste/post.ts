import { z } from 'zod'
import { ListingKind } from '../kinds.ts'
import type { ListingCandidateInput } from '../listing.ts'
import { Band } from '../match.ts'
import { CalendarDate, type Instant } from '../time.ts'
import { findTown } from '../towns.ts'
import type { Traits } from '../traits.ts'
import { ageOfField, blockOfPlace, readPost, sexOfField, sizeOfField } from './read.ts'

// A saved post (ADR-0009): a post the owner pasted in, or one a look the owner asked for saved
// (ADR-0010), stored as a listing of the one registry source for saved posts. Its link is its
// identity: saving a link already held updates that listing and never makes a second one. Two
// posts seen on one page with no links of their own are told apart by a short key the saver gives.

/** The registry source every saved post belongs to: access `capture`, never swept. */
export const SAVED_POSTS_SOURCE = 'saved-posts'

/** The most posts one save takes. A longer look's file is sent in parts. */
export const MAX_POSTS_SAVED = 100

/** A post's status as the saver read it. `reunited` marks it reunited (ADR-0009 point 6). */
export const PostStatus = z.enum(['open', 'reunited', 'unknown'])
export type PostStatus = z.infer<typeof PostStatus>

/**
 * A text field. Left out or null, the field is read from the post's words where they name it;
 * given, even empty or "unknown", it is the saver's answer and is never read over.
 */
const Field = (max: number) => z.string().trim().max(max).nullish()

/**
 * One saved post, in the shape of one line of a look's file. The screen's Add a post sends the
 * same shape, with the pasted words in `extra`. Fields the schema doesn't name are dropped.
 */
export const SavedPostInput = z.object({
  /** Tells apart two posts on one page that have no links of their own. */
  key: z.string().trim().min(1).max(60).nullish(),
  /** The site's name, as the saver wrote it. The link's host is what the screens show. */
  site: Field(100),
  /** The post's own link, or the page it was seen on. Required: it is the post's identity. */
  link: z.httpUrl().max(2000),
  /** Read from the words when left out. */
  kind: ListingKind.nullish(),
  status: PostStatus.nullish(),
  /** The day the dog was lost, found or seen: what matching weighs. Empty says no day is known. */
  date: z.union([CalendarDate, z.literal('')]).nullish(),
  /** The day the post went up, when it differs. */
  posted: CalendarDate.nullish(),
  town: Field(100),
  /** Kept as a place's words, never turned into a town. */
  zip: Field(20),
  /** Cross streets or an area, as posted. */
  place: Field(400),
  /** The dog's name. */
  name: Field(100),
  breed: Field(300),
  color: Field(300),
  sex: Field(40),
  size: Field(40),
  age: Field(60),
  marks: Field(2000),
  /** What the post's photo shows, in the saver's own words. */
  photo: Field(4000),
  /** The pound or shelter holding the dog, with its public phone. */
  holder: Field(500),
  /** The post's own words, and anything else that matters. */
  extra: Field(10_000),
  /** The photo's own address. A look leaves it out for a site that refused the app (ADR-0010 point 8). */
  photoUrl: z.httpUrl().max(2000).nullish(),
  /**
   * The key (or the link) of an older saved post of the same dog, posted twice. Both are kept, and
   * a pair between two posts of one dog is never made.
   */
  sameAs: Field(2000),
})
export type SavedPostInput = z.infer<typeof SavedPostInput>
export type SavedPostBody = z.input<typeof SavedPostInput>

const words = (max: number) => `words, at most ${max.toLocaleString('en-US')} characters, or null`
/**
 * The shape each field of a saved post takes, said the way a refusal says it, so a look whose
 * line was refused can be put right without guessing (#101).
 */
export const FIELD_SHAPES: Record<keyof SavedPostInput | 'post', string> = {
  post: 'one JSON object with at least a link',
  key: 'words, 1 to 60 characters, or null',
  site: words(100),
  link: 'a web address that starts with https:// or http://, at most 2,000 characters',
  kind: 'one of lost, found, shelter-stray, sighting or unknown, or null',
  status: 'one of open, reunited or unknown, or null',
  date: 'a day as YYYY-MM-DD, empty for none, or null',
  posted: 'a day as YYYY-MM-DD, or null',
  town: words(100),
  zip: words(20),
  place: words(400),
  name: words(100),
  breed: words(300),
  color: words(300),
  sex: words(40),
  size: words(40),
  age: words(60),
  marks: words(2000),
  photo: words(4000),
  holder: words(500),
  extra: words(10_000),
  photoUrl: 'a web address that starts with https:// or http://, at most 2,000 characters, or null',
  sameAs: 'the key or the link of the older record, at most 2,000 characters, or null',
}

/** What a refused field should have been, for each field named. A field the schema doesn't know is left out. */
export function shapesOf(fields: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    fields.flatMap((f) => (f in FIELD_SHAPES ? [[f, FIELD_SHAPES[f as keyof typeof FIELD_SHAPES]]] : [])),
  )
}

/** The body of `POST /api/posts`. */
export const SavePostsBody = z.object({ posts: z.array(z.unknown()).min(1).max(MAX_POSTS_SAVED) })

/**
 * What became of one post of a save. `merged`: another source already holds the post's link, so
 * that one listing is kept and the post's words were added to it (#101).
 */
export const SaveOutcome = z.enum(['saved', 'updated', 'merged', 'unchanged', 'refused'])
export type SaveOutcome = z.infer<typeof SaveOutcome>

export const SavedPostResult = z.object({
  outcome: SaveOutcome,
  /** The listing's id, or null for a refused post. */
  id: z.number().int().positive().nullable(),
  /** Why a post was refused (`invalid`, `link-too-long`, `save-error`), or null. */
  code: z.string().nullable(),
  /** For an invalid post, the fields that failed. Never their values. */
  fields: z.array(z.string()).default([]),
  /** For each field that failed, the shape it should take (`FIELD_SHAPES`). */
  wanted: z.record(z.string(), z.string()).default({}),
  /** The kind the post was saved as, the saver's or read from its words, or null for a refused post. */
  kind: ListingKind.nullable().default(null),
  /** For a lost post, how many likely pairs it has after the save. */
  pairs: z.number().int().min(0).default(0),
  /**
   * Whether `sameAs` named an older record that is held (`linked`) or not yet (`not-found`: it is
   * linked once that record is saved or read), or null.
   */
  sameAs: z.enum(['linked', 'not-found']).nullable().default(null),
  /** For any other post, each missing dog it was scored against, with its band. */
  matches: z.array(z.object({ dogId: z.number().int().positive(), band: Band, setAside: z.boolean() })).default([]),
})
export type SavedPostResult = z.infer<typeof SavedPostResult>

/** The answer of `POST /api/posts`: one result per post, in the order sent, and the counts. */
export const SavePostsResult = z.object({
  results: z.array(SavedPostResult),
  counts: z.object({
    saved: z.number().int().min(0),
    updated: z.number().int().min(0),
    merged: z.number().int().min(0).default(0),
    unchanged: z.number().int().min(0),
    refused: z.number().int().min(0),
  }),
  /** Whether the pairing and the matching ran after the save: only when something changed. */
  searched: z.boolean(),
})
export type SavePostsResult = z.infer<typeof SavePostsResult>

/** A listing's source key is at most this long. */
const MAX_KEY = 200
/** Query parameters that only say where a click came from, never which post. */
const TRACKING = /^(?:utm_.*|fbclid|gclid|mc_cid|mc_eid|ref|ref_src)$/i

/**
 * The post's identity: its link without a fragment or tracking parameters, and the saver's key
 * when two posts share a page. Null when it would be longer than a source key may be.
 */
export function postKey(link: string, key?: string | null): string | null {
  // packages/core is pure and has no URL type, so the link is taken apart as text: the schema
  // already checked it is an http or https address.
  const [page = ''] = link.trim().split('#')
  const at = page.indexOf('?')
  const base = (at < 0 ? page : page.slice(0, at)).replace(/^[a-z]+:\/\/[^/]+/i, (origin) => origin.toLowerCase())
  const name = (pair: string) => {
    try {
      return decodeURIComponent(pair.split('=')[0] ?? '')
    } catch {
      return pair
    }
  }
  const params =
    at < 0
      ? []
      : page
          .slice(at + 1)
          .split('&')
          .filter((p) => p !== '' && !TRACKING.test(name(p)))
  const href = params.length > 0 ? `${base}?${params.join('&')}` : base
  const id = key ? `${href}#${key}` : href
  return id.length <= MAX_KEY ? id : null
}

/** "Saint Paul, MN 55117" → "Saint Paul": the town's own name from the table, or the words given. */
function townOf(value: string): string | null {
  const plain = value
    .replace(/\b\d{5}(?:-\d{4})?\b/g, ' ')
    .replace(/,?\s*\b(?:mn|minn|minnesota)\b\.?/gi, ' ')
    .replace(/[\s,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain === '' || plain.toLowerCase() === 'unknown') return null
  return findTown(plain)?.name ?? plain.slice(0, 100)
}

const given = (v: string | null | undefined): v is string => v !== null && v !== undefined
const isUnknown = (v: string) => v === '' || /^(?:unknown|not known|n\/a|none|null|-)$/i.test(v)

/** A breed field as words: split at commas and semicolons, each kept as posted. */
function breedWordsOf(value: string, now: Instant): string[] {
  if (isUnknown(value)) return []
  return value
    .split(/[,;]/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .flatMap((w) => (w.length <= 60 ? [w] : readPost(w, now).traits.breeds))
    .slice(0, 20)
}

/**
 * A colour field as words. A look writes the post's colour and what its photo shows ("black, red
 * collar"), so only the colour words are kept, with a collar's or a car's left out. A field with
 * no colour word the tables know is kept as posted, when short.
 */
function colorWordsOf(value: string, now: Instant): string[] {
  if (isUnknown(value)) return []
  const read = readPost(value, now).traits.colors
  if (read.length > 0) return read
  const plain = value.trim().toLowerCase()
  return plain.length <= 60 ? [plain] : []
}

/**
 * The source key an older post's `sameAs` names: its link's, when it gives a link, or null when
 * it gives the saver's short key, which is found by the key alone.
 */
export function sameAsKey(sameAs: string): string | null {
  return /^https?:\/\//i.test(sameAs.trim()) ? postKey(sameAs) : null
}

/** The post's words, readable: its own words first, then what the saver noted under short labels. */
function textOf(p: SavedPostInput): string | null {
  const line = (label: string, value: string | null | undefined) =>
    given(value) && !isUnknown(value) ? [`${label}: ${value}`] : []
  const lines = [
    ...(given(p.extra) && p.extra !== '' ? [p.extra] : []),
    ...line('Name', p.name),
    ...line('Breed', p.breed),
    ...line('Colour', p.color),
    ...line('Age', p.age),
    ...line('Marks', p.marks),
    ...line('Photo', p.photo),
    ...line('Held by', p.holder),
    ...(given(p.posted) && p.date && p.posted !== p.date ? [`Posted: ${p.posted}`] : []),
  ]
  return lines.length === 0 ? null : lines.join('\n').slice(0, 20_000)
}

/**
 * The breed and the colour a saved post noted under its labels (`textOf`'s "Breed:" and "Colour:"
 * lines), read as the fields were when it was saved, at `savedAt`. A list's listing that a post
 * went into keeps the post's words apart from its own, and where its card names no breed or no
 * colour it takes the post's (ADR-0009 point 3, #31). The last such line counts: the saver's own
 * field comes after the post's words, and a later save's after an earlier one's.
 */
export function traitsInSavedWords(words: string, savedAt: Instant): Pick<Traits, 'breeds' | 'colors'> {
  const lines = words.split('\n').map((line) => line.trim())
  const field = (label: string): string | null => {
    const line = lines.findLast((l) => l.startsWith(`${label}: `))
    return line === undefined ? null : line.slice(label.length + 2)
  }
  const breed = field('Breed')
  const colour = field('Colour')
  return {
    breeds: breed === null ? [] : breedWordsOf(breed, savedAt),
    colors: colour === null ? [] : colorWordsOf(colour, savedAt),
  }
}

/** A day as the moment a listing stores: noon UTC, as the collectors store a day. */
export const noonOf = (day: CalendarDate): Instant => `${day}T12:00:00.000Z`

/**
 * One saved post as the listing it becomes, at `now` (for words such as "yesterday"), and whether
 * it marks the post reunited. A field the saver gave is used as given; one left out is read from
 * the post's own words, and stays unknown when they don't name it. Null when the link is too long
 * to be a key.
 */
export function listingOfPost(
  p: SavedPostInput,
  now: Instant,
): { candidate: ListingCandidateInput; reunited: boolean; sameAs: string | null } | null {
  const sourceKey = postKey(p.link, p.key)
  if (sourceKey === null) return null
  const words = [p.extra, p.place].filter(given).join('\n')
  const read = readPost(words, now)
  const all = readPost([p.extra, p.breed, p.photo].filter(given).join('\n'), now)
  const traits: Traits = {
    breeds: given(p.breed) ? breedWordsOf(p.breed, now) : read.traits.breeds,
    colors: given(p.color) ? colorWordsOf(p.color, now) : read.traits.colors,
    size: given(p.size) ? sizeOfField(p.size) : read.traits.size,
    sex: given(p.sex) ? sexOfField(p.sex) : read.traits.sex,
    age: given(p.age) ? ageOfField(p.age) : read.traits.age,
  }
  const day = p.date === '' ? null : (p.date ?? p.posted ?? read.day)
  // A place or postal code the saver left out is read from the words, where they name one for
  // certain (#108). A code comes from the place only (ADR-0013 point 5): with a place given, its own
  // words hold it. Marks need no such line: the words are in the text the matcher reads them from.
  const placeGiven = given(p.place) && !isUnknown(p.place)
  // A house number given is kept as its block, as one read from the words is (ADR-0003).
  const near = placeGiven ? blockOfPlace(p.place as string) : read.place
  const zip =
    given(p.zip) && !isUnknown(p.zip) ? (/^\d{5}(?:-\d{4})?$/.test(p.zip) ? p.zip : null) : placeGiven ? null : read.zip
  const place = [near, zip !== null && near?.includes(zip) !== true ? zip : null].filter(given).join(' ')
  return {
    candidate: {
      sourceId: SAVED_POSTS_SOURCE,
      sourceKey,
      url: p.link,
      kind: p.kind ?? read.kind,
      // A breed named anywhere, or a word for a dog, says dog; a cat's words say another animal.
      species: traits.breeds.length > 0 ? 'dog' : all.species,
      postedAt: day === null ? null : noonOf(day),
      placeText: place === '' ? null : place.slice(0, 500),
      town: given(p.town) ? townOf(p.town) : read.town,
      county: null,
      traits,
      text: textOf(p),
      photoUrls: given(p.photoUrl) ? [p.photoUrl] : [],
      // ADR-0009 point 3: no contact line is kept in a field of its own.
      contact: null,
    },
    reunited: p.status === 'reunited',
    sameAs: given(p.sameAs) && !isUnknown(p.sameAs) ? p.sameAs : null,
  }
}
