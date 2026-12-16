import {
  Age,
  type Dog,
  type ListingKind,
  type ReadField,
  type SavedPostBody,
  type SavedPostResult,
  Sex,
  Size,
} from '@jillandseek/core'
import { type FormEvent, type RefObject, useCallback, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { fetchDogs } from '../api/dogs.ts'
import { readPostWords, savePosts } from '../api/posts.ts'
import { Choice } from '../components/Choice.tsx'
import { DayPicker } from '../components/DayPicker.tsx'
import { Icon } from '../components/Icon.tsx'
import { TownPicker } from '../components/TownPicker.tsx'
import { KIND_WORDS } from './ListingCard.tsx'
import {
  PICTURE_WORDS,
  type PictureResult,
  PostPictureField,
  printPostPicture,
  usePastedPicture,
  usePhotoPrintsReady,
} from './PostPicture.tsx'
import './search.css'
import './AddPost.css'

// Add a post (#90, ADR-0009): the owner pastes a lost or found post read on another site. Its
// words are read by rule on this computer (never by a model), the owner checks what was read,
// and it is saved as a listing and searched at once: a lost post against every other listing, a
// found post or a sighting against the missing dogs. Its link is its identity, so saving the same
// link again updates it. Nothing here reaches the post's site.

type Fields = {
  words: string
  link: string
  photoUrl: string
  kind: ListingKind
  town: string
  day: string
  place: string
  zip: string
  breeds: string
  colors: string
  size: Size
  sex: Sex
  age: Age
  marks: string
}

/** The fields the reader can fill. Until read or typed in, they are left for the server to read. */
type Answer = 'kind' | 'town' | 'day' | 'breeds' | 'colors' | 'size' | 'sex' | 'age'

const EMPTY: Fields = {
  words: '',
  link: '',
  photoUrl: '',
  kind: 'unknown',
  town: '',
  day: '',
  place: '',
  zip: '',
  breeds: '',
  colors: '',
  size: 'unknown',
  sex: 'unknown',
  age: 'unknown',
  marks: '',
}

const KINDS: readonly ListingKind[] = ['lost', 'found', 'sighting', 'shelter-stray', 'unknown']
const KIND_CHOICE: Record<ListingKind, string> = { ...KIND_WORDS, unknown: 'Not known' }
const SIZE_WORDS: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large', unknown: 'Not known' }
const SEX_WORDS: Record<Sex, string> = { male: 'Male', female: 'Female', unknown: 'Not known' }
const AGE_WORDS: Record<Age, string> = {
  puppy: 'Puppy',
  young: 'Young',
  adult: 'Adult',
  senior: 'Senior',
  unknown: 'Not known',
}
const BAND_WORDS = { strong: 'Strong', possible: 'Possible', weak: 'Weak' } as const

type Problem = { field: 'link' | 'photoUrl' | 'words' | 'day' | 'zip'; text: string }

const isWebAddress = (value: string, https = false) => {
  try {
    const url = new URL(value)
    return https ? url.protocol === 'https:' : url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

const split = (words: string) =>
  words
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean)

/** What the screen asks before it saves. */
function check(f: Fields, answered: Set<Answer>): Problem[] {
  const problems: Problem[] = []
  if (f.link.trim() === '') problems.push({ field: 'link', text: "Paste the post's link: it is how the post is kept." })
  else if (!isWebAddress(f.link.trim()))
    problems.push({ field: 'link', text: 'The link must be a web address that starts with https://.' })
  if (f.photoUrl.trim() !== '' && !isWebAddress(f.photoUrl.trim(), true))
    problems.push({ field: 'photoUrl', text: "The photo's address must start with https://." })
  if (f.zip.trim() !== '' && !/^\d{5}(?:-\d{4})?$/.test(f.zip.trim()))
    problems.push({ field: 'zip', text: 'A postal code is five digits.' })
  if (f.words.trim() === '' && answered.size === 0 && f.marks.trim() === '')
    problems.push({ field: 'words', text: "Paste the post's words, or fill in what it says." })
  return problems
}

/** The post as the API takes it: a field the owner left to the words is not sent, so it is read. */
function bodyOf(f: Fields, answered: Set<Answer>): SavedPostBody {
  const given = <T,>(field: Answer, value: T) => (answered.has(field) ? value : null)
  return {
    link: f.link.trim(),
    kind: given('kind', f.kind),
    date: given('day', f.day),
    town: given('town', f.town.trim()),
    zip: f.zip.trim() || null,
    place: f.place.trim() || null,
    breed: given('breeds', split(f.breeds).join(', ')),
    color: given('colors', split(f.colors).join(', ')),
    size: given('size', f.size),
    sex: given('sex', f.sex),
    age: given('age', f.age),
    marks: f.marks.trim() || null,
    extra: f.words.trim() || null,
    photoUrl: f.photoUrl.trim() || null,
  }
}

/** A refusal's fields, by the API's names, as the screen's own. */
const FIELD_OF: Record<string, Problem['field']> = {
  link: 'link',
  photoUrl: 'photoUrl',
  date: 'day',
  zip: 'zip',
  extra: 'words',
}

/** What a save did, and what became of the picture given with it (null when none was). */
type Saved = { result: SavedPostResult; dogs: Dog[]; picture: PictureResult | null }

export function AddPost() {
  const [, navigate] = useLocation()
  const [fields, setFields] = useState<Fields>(EMPTY)
  const [answered, setAnswered] = useState<Set<Answer>>(new Set())
  const [read, setRead] = useState<Partial<Record<ReadField, string>>>({})
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [problems, setProblems] = useState<Problem[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [picture, setPicture] = useState<File | null>(null)
  const [pictureNote, setPictureNote] = useState('')
  const printsReady = usePhotoPrintsReady()
  usePastedPicture(
    printsReady && saved === null,
    setPicture,
    useCallback((note: string) => setPictureNote(note), []),
  )
  const summary = useRef<HTMLDivElement>(null)
  const result = useRef<HTMLElement>(null)

  /** A field the owner set: it is theirs now, and no longer marked as read from the post. */
  const set =
    <K extends keyof Fields>(name: K) =>
    (value: Fields[K]) => {
      setFields((f) => ({ ...f, [name]: value }))
      // The place, the postal code and the marks are always sent as they stand: changing one only
      // takes off its mark of having been read.
      if (name === 'place' || name === 'zip' || name === 'marks') setRead((r) => ({ ...r, [name]: undefined }))
      else if (name !== 'words' && name !== 'link' && name !== 'photoUrl') {
        setAnswered((a) => new Set(a).add(name as Answer))
        setRead((r) => ({ ...r, [name]: undefined }))
      }
    }
  const typed = (name: keyof Fields) => (e: { target: { value: string } }) => set(name)(e.target.value as never)

  const readWords = async () => {
    if (fields.words.trim() === '') {
      setReadNote("Paste the post's words first.")
      return
    }
    setReading(true)
    setReadNote('Reading the words…')
    try {
      const r = await readPostWords(fields.words)
      setFields((f) => ({
        ...f,
        kind: r.kind,
        town: r.town ?? '',
        day: r.day ?? '',
        breeds: r.traits.breeds.join(', '),
        colors: r.traits.colors.join(', '),
        size: r.traits.size,
        sex: r.traits.sex,
        age: r.traits.age,
        // What the words don't name is left as the owner typed it.
        place: r.place ?? f.place,
        zip: r.zip ?? f.zip,
        marks: r.marks ?? f.marks,
      }))
      setAnswered(new Set<Answer>(['kind', 'town', 'day', 'breeds', 'colors', 'size', 'sex', 'age']))
      setRead(r.from)
      const n = Object.keys(r.from).filter((k) => k !== 'species').length
      setReadNote(
        n === 0
          ? 'Nothing could be read from the words. Fill in what the post says.'
          : `${n} ${n === 1 ? 'field was' : 'fields were'} read from the words. Check ${n === 1 ? 'it' : 'them'}, then save.`,
      )
    } catch {
      setReadNote('The words could not be read. Fill in what the post says yourself.')
    } finally {
      setReading(false)
    }
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const found = check(fields, answered)
    setProblems(found)
    setFailed(false)
    if (found.length > 0) {
      requestAnimationFrame(() => summary.current?.focus())
      return
    }
    setBusy(true)
    try {
      const answer = await savePosts([bodyOf(fields, answered)])
      const one = answer.results[0]
      if (one === undefined) throw new Error('no answer')
      if (one.outcome === 'refused') {
        const named = one.fields.map((f) => FIELD_OF[f]).filter((f): f is Problem['field'] => f !== undefined)
        setProblems(
          one.code === 'link-too-long'
            ? [{ field: 'link', text: 'The link is too long to keep. Use the shortest link to the post.' }]
            : named.length > 0
              ? named.map((field) => ({ field, text: `Check the ${field === 'day' ? 'day' : field}: it was refused.` }))
              : [{ field: 'link', text: 'The post was refused. Check its link and words.' }],
        )
        requestAnimationFrame(() => summary.current?.focus())
        return
      }
      // The picture is read into the post's print before the pairs are shown, so they can be sorted
      // by it. A post a list already holds keeps that list's own photo.
      let printed: PictureResult | null = null
      if (picture !== null && one.id !== null) {
        printed = one.outcome === 'merged' ? 'not-used' : await printPostPicture(one.id, picture)
      }
      // A lost post with likely pairs is shown with them, on the Lost posts page.
      if (one.kind === 'lost' && one.pairs > 0 && one.id !== null) {
        navigate(`/lost-posts?post=${one.id}`)
        return
      }
      const dogs = one.matches.length > 0 ? await fetchDogs().catch(() => []) : []
      setSaved({ result: one, dogs, picture: printed })
      requestAnimationFrame(() => result.current?.focus())
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const another = () => {
    setFields(EMPTY)
    setAnswered(new Set())
    setRead({})
    setReadNote('')
    setPreview(null)
    setProblems([])
    setSaved(null)
    setPicture(null)
    setPictureNote('')
  }

  const has = (field: Problem['field']) => problems.some((p) => p.field === field)
  const problemFor = (field: Problem['field']) => {
    const p = problems.find((x) => x.field === field)
    return p ? (
      <p id={`post-${field}-problem`} className="field__problem">
        {p.text}
      </p>
    ) : null
  }
  const describedBy = (field: Problem['field'], ...more: (string | false)[]) =>
    [...more, has(field) && `post-${field}-problem`].filter(Boolean).join(' ') || undefined
  /** Marks a field the words filled, until the owner changes it. */
  const fromWords = (name: ReadField) =>
    read[name] !== undefined ? (
      <span className="from-photo" id={`post-${name}-read`} title={`Read from: ${read[name]}`}>
        Read from the post
      </span>
    ) : null
  const readId = (name: ReadField) => (read[name] !== undefined ? `post-${name}-read` : undefined)
  const optional = <span className="field__optional">(optional)</span>

  if (saved !== null) return <SavedNote saved={saved} focus={result} onAnother={another} />

  return (
    <>
      <h1 data-kicker="Saved posts">Add a post</h1>
      <p className="lead">
        Paste a lost or found post you read on another site. Jill and Seek reads its words here, you check what was
        read, and once it is saved it is searched at once.
      </p>
      <p className="note">
        Only the link, what you check here and the words you paste are kept, and from a picture only its photo print.
        Leave out names and phone numbers: the post itself keeps them.
      </p>

      <form className="dog-form add-post" onSubmit={onSubmit} noValidate aria-label="A post to save">
        {problems.length > 0 && (
          <div className="problems" ref={summary} tabIndex={-1} role="alert">
            <h2>Check {problems.length === 1 ? 'this' : 'these'} first</h2>
            <ul>
              {problems.map((p) => (
                <li key={p.field}>
                  <a
                    href={`#post-${p.field}`}
                    onClick={(e) => {
                      e.preventDefault()
                      document.getElementById(`post-${p.field}`)?.focus()
                    }}
                  >
                    {p.text}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {failed && (
          <p className="add-post__failed" role="alert">
            The post could not be saved. Check that Jill and Seek is running, then save again.
          </p>
        )}

        <div className="composer">
          <fieldset className="group add-post__paste">
            <legend>The post</legend>
            <div className="field">
              <label htmlFor="post-words">The post's words</label>
              <textarea
                id="post-words"
                value={fields.words}
                onChange={typed('words')}
                rows={9}
                maxLength={10_000}
                aria-describedby={describedBy('words', 'post-words-hint')}
                aria-invalid={has('words') || undefined}
                placeholder="Paste the post here"
              />
              <p id="post-words-hint" className="field__hint">
                As the post wrote them. They are read on this computer, by rule.
              </p>
              {problemFor('words')}
            </div>
            <div className="add-post__read">
              <button type="button" className="button button--quiet" onClick={readWords} disabled={reading}>
                <Icon name="frame" size={18} />
                {reading ? 'Reading…' : 'Read the words'}
              </button>
              <p className="read-note" role="status">
                {readNote}
              </p>
            </div>
            <div className="field">
              <label htmlFor="post-link">Link to the post</label>
              <input
                id="post-link"
                type="url"
                inputMode="url"
                value={fields.link}
                onChange={typed('link')}
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                aria-invalid={has('link') || undefined}
                aria-describedby={describedBy('link', 'post-link-hint')}
              />
              <p id="post-link-hint" className="field__hint">
                The same link saved again updates the post, never a second copy.
              </p>
              {problemFor('link')}
            </div>
            <div className="field">
              <label htmlFor="post-photoUrl">Photo address {optional}</label>
              <input
                id="post-photoUrl"
                type="url"
                inputMode="url"
                value={fields.photoUrl}
                onChange={(e) => {
                  set('photoUrl')(e.target.value)
                  setPreview(null)
                }}
                onBlur={() => setPreview(isWebAddress(fields.photoUrl.trim(), true) ? fields.photoUrl.trim() : null)}
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                aria-invalid={has('photoUrl') || undefined}
                aria-describedby={describedBy('photoUrl', 'post-photoUrl-hint')}
              />
              <p id="post-photoUrl-hint" className="field__hint">
                Right-click the post's photo and copy its address. Your browser shows it from the post's site.
              </p>
              {problemFor('photoUrl')}
              {preview !== null && (
                <img
                  className="add-post__photo"
                  src={preview}
                  alt="From the post, at the address above"
                  referrerPolicy="no-referrer"
                />
              )}
            </div>
            {printsReady && <PostPictureField picture={picture} onChange={setPicture} note={pictureNote} />}
          </fieldset>

          <div className="composer__fields">
            <fieldset className="group">
              <legend>What it says</legend>
              <Choice
                id="post-kind"
                label="The post is"
                value={fields.kind}
                options={KINDS}
                words={KIND_CHOICE}
                onChange={set('kind')}
                describedBy={readId('kind')}
                tag={fromWords('kind')}
              />
              <div className="field">
                <div className="field__head">
                  <label htmlFor="post-town">Minnesota town</label>
                  {fromWords('town')}
                </div>
                <TownPicker
                  id="post-town"
                  value={fields.town}
                  onChange={set('town')}
                  describedBy={['post-town-hint', readId('town')].filter(Boolean).join(' ')}
                />
                <p id="post-town-hint" className="field__hint">
                  Where the dog was lost or found. Leave it empty if the post names no town.
                </p>
              </div>
              <div className="field-row field-row--wide">
                <div className="field">
                  <div className="field__head">
                    <label htmlFor="post-day" id="post-day-label">
                      Day lost or found
                    </label>
                    {fromWords('day')}
                  </div>
                  <DayPicker
                    id="post-day"
                    value={fields.day}
                    onChange={set('day')}
                    labelledBy="post-day-label"
                    describedBy={readId('day')}
                    noFuture
                    quick
                    clearable
                  />
                </div>
                <div className="field">
                  <div className="field__head">
                    <label htmlFor="post-place">Street or landmark {optional}</label>
                    {fromWords('place')}
                  </div>
                  <input
                    id="post-place"
                    value={fields.place}
                    onChange={typed('place')}
                    maxLength={400}
                    autoComplete="off"
                    aria-describedby={readId('place')}
                  />
                </div>
                <div className="field">
                  <div className="field__head">
                    <label htmlFor="post-zip">Postal code {optional}</label>
                    {fromWords('zip')}
                  </div>
                  <input
                    id="post-zip"
                    value={fields.zip}
                    onChange={typed('zip')}
                    inputMode="numeric"
                    maxLength={10}
                    autoComplete="off"
                    placeholder="55401"
                    aria-invalid={has('zip') || undefined}
                    aria-describedby={describedBy('zip', readId('zip') ?? false)}
                  />
                  {problemFor('zip')}
                </div>
              </div>
            </fieldset>

            <fieldset className="group">
              <legend>What the dog looks like</legend>
              <div className="field-row field-row--wide">
                <div className="field">
                  <div className="field__head">
                    <label htmlFor="post-breeds">Breed words</label>
                    {fromWords('breeds')}
                  </div>
                  <input
                    id="post-breeds"
                    value={fields.breeds}
                    onChange={typed('breeds')}
                    autoComplete="off"
                    placeholder="lab mix, shepherd"
                    aria-describedby={readId('breeds')}
                  />
                </div>
                <div className="field">
                  <div className="field__head">
                    <label htmlFor="post-colors">Colours</label>
                    {fromWords('colors')}
                  </div>
                  <input
                    id="post-colors"
                    value={fields.colors}
                    onChange={typed('colors')}
                    autoComplete="off"
                    placeholder="tan, white"
                    aria-describedby={readId('colors')}
                  />
                </div>
              </div>
              <div className="choices">
                <Choice
                  id="post-size"
                  label="Size"
                  value={fields.size}
                  options={Size.options}
                  words={SIZE_WORDS}
                  onChange={set('size')}
                  describedBy={readId('size')}
                  tag={fromWords('size')}
                />
                <Choice
                  id="post-sex"
                  label="Sex"
                  value={fields.sex}
                  options={Sex.options}
                  words={SEX_WORDS}
                  onChange={set('sex')}
                  describedBy={readId('sex')}
                  tag={fromWords('sex')}
                />
                <Choice
                  id="post-age"
                  label="Age"
                  value={fields.age}
                  options={Age.options}
                  words={AGE_WORDS}
                  onChange={set('age')}
                  describedBy={readId('age')}
                  tag={fromWords('age')}
                />
              </div>
              <div className="field">
                <div className="field__head">
                  <label htmlFor="post-marks">Distinguishing marks {optional}</label>
                  {fromWords('marks')}
                </div>
                <textarea
                  id="post-marks"
                  value={fields.marks}
                  onChange={typed('marks')}
                  rows={2}
                  maxLength={2000}
                  aria-describedby={readId('marks')}
                />
              </div>
            </fieldset>

            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy || reading}>
                {busy ? 'Saving…' : 'Save and search'}
                <Icon name="arrowRight" />
              </button>
              <Link href="/lost-posts" className="text-button">
                Back to Lost posts
              </Link>
            </div>
          </div>
        </div>
      </form>
    </>
  )
}

/** What a save did: the lost post's pairs, or the missing dogs the post matched. */
function SavedNote({
  saved: { result, dogs, picture },
  focus,
  onAnother,
}: {
  saved: Saved
  focus: RefObject<HTMLElement | null>
  onAnother: () => void
}) {
  const label = (id: number) => dogs.find((d) => d.id === id)?.label ?? `Dog ${id}`
  const kept = result.matches.filter((m) => m.band !== 'weak' && !m.setAside)
  const heading =
    result.outcome === 'saved'
      ? 'The post is saved'
      : result.outcome === 'updated'
        ? 'The post was held already, and is updated'
        : result.outcome === 'merged'
          ? 'A list the app reads holds this post: its words were added there'
          : 'The post was held already, unchanged'
  return (
    <>
      <h1 data-kicker="Saved posts">Add a post</h1>
      <section className="add-post__saved" ref={focus} tabIndex={-1} aria-labelledby="post-saved-heading">
        <h2 id="post-saved-heading">{heading}</h2>
        {picture !== null && <p className="add-post__picture-kept">{PICTURE_WORDS[picture]}</p>}
        {result.kind === 'lost' ? (
          <p>
            {result.pairs === 0
              ? 'It was searched against every other listing and has no likely pair yet. It is searched again after each sweep.'
              : `It was searched against every other listing: ${result.pairs} likely ${result.pairs === 1 ? 'pair' : 'pairs'}.`}
          </p>
        ) : result.matches.length === 0 ? (
          <p>It was searched against your missing dogs. There are none to search for yet.</p>
        ) : (
          <>
            <p>
              It was searched against your missing dogs:{' '}
              {kept.length === 0 ? 'none is a strong or possible match.' : 'go and see the dog, in person.'}
            </p>
            {kept.length > 0 && (
              <ul className="add-post__matches">
                {kept.map((m) => (
                  <li key={m.dogId}>
                    <span className={`band band--${m.band}`}>{BAND_WORDS[m.band]}</span>
                    <Link href={`/dogs/${m.dogId}`}>{label(m.dogId)}</Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <div className="form-actions">
          <Link href="/lost-posts" className="button button--primary">
            See Lost posts
            <Icon name="arrowRight" />
          </Link>
          <button type="button" className="button button--quiet" onClick={onAnother}>
            <Icon name="plus" size={18} />
            Add another post
          </button>
        </div>
      </section>
    </>
  )
}
