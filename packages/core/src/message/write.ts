import type { Listing } from '../listing.ts'
import { MARK_WORDS } from '../match/marks.ts'
import { blockOfPlace } from '../paste/read.ts'
import type { Sex } from '../traits.ts'
import { type AtPound, poundOf } from './pounds.ts'

// A message to copy for a pair worth telling someone about (#106): one to the family of the lost
// post, one to whoever holds or saw the other dog. Pure: written by rule from the two listings and
// the pair's reasons, and nothing is sent, opened, stored or asked of a model. Each is at most five
// sentences: who is writing, the other post with where and when, that the photos can't settle it,
// and the one question that might. A pair is a ranking, never an identification (ADR-0001 point
// 3), so no message says the two are one dog. No word of a post's contact lines, and no name, is
// ever written: the words come from the traits, the place, the day, the link and the pound table.

/** The one thing to ask: the white on the chest or toes, the eyes, a chip scan, or a clear photo. */
export type SettlingCheck = 'white' | 'eyes' | 'chip' | 'face'

/** Who a message is for. */
export type MessageTo = 'family' | 'finder' | 'pound' | 'shelter' | 'spotter' | 'poster'

export type PairMessage = {
  to: MessageTo
  /** Who it is for, as the screen says it: "To the finder". */
  label: string
  /** The words, for the person to read, change and copy. */
  text: string
  /** The post it would be sent from. */
  url: string
  /** That link's words: "Open the found post". */
  linkWords: string
}

export type PairMessages = { family: PairMessage; other: PairMessage; check: SettlingCheck }

const HELLO = "Hi, I'm a volunteer who compares lost and found posts."
const VOLUNTEER = "I'm a volunteer who compares lost and found posts."

// What a post's words say about each thing to ask. "Keep an eye out" and "eye contact" are not
// about the dog's eyes.
const NOT_EYES = /\b(?:keep|keeping|kept|have|has) (?:an|a|your|their|our) eyes? (?:out|open|on)\b|\beye contact\b/g
const SAYS: Record<Exclude<SettlingCheck, 'face'>, RegExp> = {
  white: /\b(?:chest|bib|blaze|toes?|paws?|feet|socks)\b/,
  eyes: /\beye[sd]?\b/,
  chip: /\b(?:micro ?)?chip(?:ped|s)?\b/,
}

function says(listing: Listing, check: Exclude<SettlingCheck, 'face'>): boolean {
  return SAYS[check].test((listing.text ?? '').toLowerCase().replace(NOT_EYES, ' '))
}

/** A pound or shelter holds the other dog: it scans for a chip, so a chip is never asked. */
const held = (other: Listing, at: AtPound | null) => other.kind === 'shelter-stray' || at?.how === 'holds'

/**
 * The one question that might settle a pair, from what the two posts don't both say. The questions
 * go to whoever has the other dog, so only what the other post leaves out is asked: first what
 * the lost post names and the other leaves out, then what neither names. The order is the white on
 * the chest or toes, the eyes, then a chip scan; a chip is never asked of a pound or of someone who
 * only saw the dog. With all of it said on both sides, a clear photo of the face.
 */
export function settlingCheck(lost: Listing, other: Listing): SettlingCheck {
  const order: Exclude<SettlingCheck, 'face'>[] =
    held(other, poundOf(other)) || other.kind === 'sighting' ? ['white', 'eyes'] : ['white', 'eyes', 'chip']
  const open = order.filter((c) => !says(other, c))
  return open.find((c) => says(lost, c)) ?? open[0] ?? 'face'
}

type Pronouns = { he: string; his: string }

function pronouns(sex: Sex): Pronouns {
  if (sex === 'male') return { he: 'he', his: 'his' }
  if (sex === 'female') return { he: 'she', his: 'her' }
  return { he: 'the dog', his: 'its' }
}

/** The question as the family asks it of someone: "ask the finder whether he has ...". */
function askWords(check: SettlingCheck, p: Pronouns, past: boolean): string {
  switch (check) {
    case 'white':
      return `whether ${p.he} ${past ? 'had' : 'has'} any white on ${p.his} chest or toes`
    case 'eyes':
      return `what colour ${p.his} eyes ${past ? 'were' : 'are'}`
    case 'chip':
      return `whether ${p.he} has been scanned for a microchip, which any vet does for free`
    case 'face':
      return `for a clear photo of ${p.his} face`
  }
}

/** The question asked straight out, without its question mark: "could you tell me whether ...". */
function questionWords(check: SettlingCheck, p: Pronouns, past: boolean): string {
  if (check !== 'face') return `could you tell me ${askWords(check, p, past)}`
  return past ? `did you get a clear look at ${p.his} face` : `could you share a clear photo of ${p.his} face`
}

const unique = (words: readonly string[]) => [...new Set(words.map((w) => w.trim()).filter((w) => w !== ''))]

/** "black", "black and white", "black, tan and white". */
function listed(words: readonly string[]): string {
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/** A shared telling mark from the pair's reasons, as words after a dog: "with a docked tail". */
function sharedMark(reasons: readonly string[]): string | null {
  const marks: readonly string[] = Object.values(MARK_WORDS)
  const reason = reasons.find((r) => marks.includes(r))
  return reason === undefined ? null : reason.replace(/^Both have /, 'with ').replace(/^Both are /, '')
}

/** "a young tan and black male boxer and pit bull mix", from the listing's traits only. */
function describe(listing: Listing, mark: string | null): string {
  const t = listing.traits
  const puppy = t.age === 'puppy'
  const breeds = unique(t.breeds).slice(0, 2)
  const mix = breeds.length > 1 && !breeds.some((b) => /\bmix/.test(b)) ? ' mix' : ''
  const what = breeds.length === 0 ? (puppy ? 'puppy' : 'dog') : `${breeds.join(' and ')}${mix}${puppy ? ' puppy' : ''}`
  const words = [
    // A size says little beside a breed, so it is given only without one.
    breeds.length === 0 && t.size !== 'unknown' ? (t.size === 'medium' ? 'medium-sized' : t.size) : null,
    t.age === 'young' ? 'young' : t.age === 'senior' ? 'older' : null,
    listed(unique(t.colors).slice(0, 3)) || null,
    t.sex === 'unknown' ? null : t.sex,
    what,
    mark,
  ].filter((w) => w !== null)
  const phrase = words.join(' ')
  return `${/^[aeiou]/i.test(phrase) ? 'an' : 'a'} ${phrase}`
}

const MN_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric' })
const DAY_MS = 24 * 60 * 60 * 1000

/** " on December 9", on Minnesota's calendar, or nothing when the post gives no date. */
const onDay = (listing: Listing) =>
  listing.postedAt === null ? '' : ` on ${MN_DAY.format(new Date(listing.postedAt))}`

/** ", 6 days after your post", or nothing when either post has no date or the other came first. */
function afterLost(lost: Listing, other: Listing): string {
  if (lost.postedAt === null || other.postedAt === null) return ''
  const days = Math.floor((Date.parse(other.postedAt) - Date.parse(lost.postedAt)) / DAY_MS)
  if (days < 0) return ''
  if (days === 0) return ', within a day of your post'
  if (days < 14) return `, ${days} day${days === 1 ? '' : 's'} after your post`
  return `, ${Math.floor(days / 7)} weeks after your post`
}

const wordsOf = (text: string | null) => new Set((text ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])

/**
 * Where a post says the dog was, as it said it when that is short and shares no word with either
 * post's contact lines; otherwise its town or county. Null when none is known.
 */
function placeOf(listing: Listing, contact: Set<string>): string | null {
  // A house number may be someone's home: it is said as its block (ADR-0003).
  const said = blockOfPlace((listing.placeText ?? '').replace(/\s+/g, ' ').trim())
  if (said !== '' && said.length <= 60 && ![...wordsOf(said)].some((w) => contact.has(w))) return said
  if (listing.town !== null) return listing.town
  if (listing.county !== null) return /\bcounty$/i.test(listing.county) ? listing.county : `${listing.county} County`
  return null
}

const near = (place: string | null) => (place === null ? '' : ` near ${place}`)
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The two messages for one pair: the lost post, the other listing and the pair's reasons. */
export function writePairMessages(lost: Listing, other: Listing, reasons: readonly string[]): PairMessages {
  const contact = new Set([...wordsOf(lost.contact), ...wordsOf(other.contact)])
  const at = poundOf(other)
  const check = settlingCheck(lost, other)
  const from = lost.photoUrls.length > 0 && other.photoUrls.length > 0 ? 'the photos' : 'the posts'
  // The other dog's pronouns, from its own post or else the lost post's.
  const p = pronouns(other.traits.sex === 'unknown' ? lost.traits.sex : other.traits.sex)
  const yours = lost.traits.sex === 'male' ? 'him' : lost.traits.sex === 'female' ? 'her' : 'your dog'
  const desc = describe(other, sharedMark(reasons))
  const otherPlace = placeOf(other, contact)
  const lostAt = `${near(placeOf(lost, contact))}${onDay(lost)}`
  const lostDesc = describe(lost, null)
  const ending = `I hope this helps you find ${yours}.`

  const family = (lines: string[]): PairMessage => ({
    to: 'family',
    label: 'To the family',
    text: lines.join(' '),
    url: lost.url,
    linkWords: 'Open the lost post',
  })
  const toOther = (to: MessageTo, label: string, linkWords: string, lines: string[]): PairMessage => ({
    to,
    label,
    text: lines.join(' '),
    url: other.url,
    linkWords,
  })

  if (held(other, at)) {
    const pound = at?.pound ?? null
    const number = at?.number ?? null
    const call =
      pound === null
        ? `I can't be sure from ${from}, but I'd contact the shelter soon, because stray holds are short.`
        : `I can't be sure from ${from}, but I'd call soon, because stray holds are short: ${pound.phone}${number === null ? '' : `, animal number ${number}`}.`
    const subject = number === null ? `A dog you took in${onDay(other)}` : `Your animal ${number}`
    return {
      check,
      family: family([
        HELLO,
        `${pound?.name ?? 'A shelter'} took in ${desc}${onDay(other)}${otherPlace === null ? '' : `, found near ${otherPlace}`}: ${other.url}.`,
        call,
        `When you call, ask ${askWords(check, p, false)}.`,
        ending,
      ]),
      other: toOther(
        pound === null ? 'shelter' : 'pound',
        pound === null ? 'To the shelter' : `To ${pound.name}`,
        "Open the shelter's page",
        [
          HELLO,
          `${subject} might be worth comparing with ${lostDesc} reported lost${lostAt}: ${lost.url}.`,
          `I can't be sure from ${from}, so ${questionWords(check, p, false)}?`,
          'Thank you for all you do.',
        ],
      ),
    }
  }

  const sighting = other.kind === 'sighting'
  const found = other.kind === 'found'
  const what = sighting ? `Someone saw ${desc}` : found ? `${capital(desc)} was found` : `A post shows ${desc}`
  const who = found ? 'the finder' : 'whoever posted it'
  const named = at?.how === 'named' ? at.pound : null
  return {
    check,
    family: family([
      HELLO,
      `${what}${near(otherPlace)}${onDay(other)}${afterLost(lost, other)}: ${other.url}.`,
      named === null
        ? `I can't be sure from ${from}, but it's worth a look.`
        : `I can't be sure from ${from}, but the post names ${named.name} (${named.phone}), and stray holds are short, so I'd call them soon.`,
      `If you think it could be ${yours}, ask ${who} ${askWords(check, p, sighting)}.`,
      ending,
    ]),
    other: toOther(
      sighting ? 'spotter' : found ? 'finder' : 'poster',
      sighting ? 'To whoever saw the dog' : found ? 'To the finder' : 'To whoever posted it',
      sighting ? 'Open the sighting' : found ? 'Open the found post' : 'Open the post',
      [
        sighting
          ? 'Hi, thank you for posting what you saw.'
          : found
            ? 'Hi, thank you for helping this dog.'
            : 'Hi, thank you for posting this.',
        VOLUNTEER,
        `${capital(lostDesc)} was reported lost${lostAt}: ${lost.url}.`,
        `I can't be sure from ${from}, so ${questionWords(check, p, sighting)}?`,
      ],
    ),
  }
}
