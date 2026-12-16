import { z } from 'zod'
import { Species } from '../kinds.ts'
import { readMarks } from '../match/marks.ts'
import { isBreedPhrase, isColorPhrase, MAX_BREED_PHRASE } from '../match/words.ts'
import { CalendarDate, type Instant } from '../time.ts'
import { findTown, TOWNS, townKey } from '../towns.ts'
import { type Age, type Sex, type Size, Traits } from '../traits.ts'
import { NOT_ZIP_BEFORE } from '../zips.ts'
import { ZIP_ROWS } from '../zips-data.ts'

// Reading a post's words into a listing's traits (#88, ADR-0009 point 4): by rule, with the
// matcher's own word tables, and never by a model. Pure: the time is passed in and nothing is read
// or sent. It never guesses: a field the words don't name stays unknown, two answers that
// disagree leave it unknown, and a name, a phone number or an address is never copied into a
// trait, since only words from the tables are taken. For each field it fills it gives the words
// it read, so whoever saves the post can see why and correct it first.

/** The fields the reader may fill. */
export const ReadField = z.enum([
  'kind',
  'species',
  'breeds',
  'colors',
  'size',
  'sex',
  'age',
  'town',
  'day',
  'place',
  'zip',
  'marks',
])
export type ReadField = z.infer<typeof ReadField>

/** What the reader can tell a post is. A shelter stray is only ever said by the saver. */
export const ReadKind = z.enum(['lost', 'found', 'sighting', 'unknown'])
export type ReadKind = z.infer<typeof ReadKind>

/** What one post's words gave. */
export const PostRead = z.object({
  kind: ReadKind,
  species: Species,
  traits: Traits,
  /** A Minnesota town from the towns table, by its own name. */
  town: z.string().nullable(),
  /** The day the dog was lost, found or seen, when the words give one. */
  day: CalendarDate.nullable(),
  /**
   * Where, finer than the town: a block, two cross streets, a street or a landmark, as the post
   * wrote it. A house number is never kept: it is given as its block (ADR-0003).
   */
  place: z.string().nullable().default(null),
  /** A postal code of Minnesota or near its border, from the codes table. */
  zip: z.string().nullable().default(null),
  /** The phrases that name a telling mark, as the post wrote them, with no name or contact detail. */
  marks: z.string().nullable().default(null),
  /** For each field filled, the words it was read from, as the post wrote them. */
  from: z.partialRecord(ReadField, z.string()),
  /** For each field left unknown because the words disagree, the words that disagree. */
  unsure: z.partialRecord(ReadField, z.string()),
})
export type PostRead = z.infer<typeof PostRead>

type Token = { word: string; start: number; end: number }

/** The words of a text, lower case, with where each stands. "&" is read as "and". */
function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  for (const m of text.matchAll(/[A-Za-z]+(?:['’][A-Za-z]+)?|\d+|&/g)) {
    const word = m[0] === '&' ? 'and' : m[0].toLowerCase().replace('’', "'")
    tokens.push({ word, start: m.index, end: m.index + m[0].length })
  }
  return tokens
}

const span = (text: string, tokens: Token[], from: number, to: number) =>
  text.slice((tokens[from] as Token).start, (tokens[to - 1] as Token).end)

// Towns. Many Minnesota towns share a name with a person, a dog or a street (Jordan, Jasper,
// Lowry), so a town is read only where the words place it: after "in", "near" and the like, before
// "MN", or after a label such as "Location". Minneapolis and Saint Paul are read anywhere.

const TOWN_WORDS = Math.max(...TOWNS.map((t) => t.name.split(' ').length))

/**
 * The town these words are the name of, without a state: "Blaine" or "Fargo", never "Blaine MN",
 * whose "MN" is the town's state and read as such below. A town over the border is read like a
 * Minnesota one, where the words place it, and only when no Minnesota town has its name (#103).
 */
function ownName(phrase: string): string | undefined {
  const town = findTown(phrase)
  if (town === null) return undefined
  return townKey(town.state === 'MN' ? town.name : town.name.slice(0, town.name.lastIndexOf(','))) === phrase
    ? town.name
    : undefined
}
const ANYWHERE = new Set(['minneapolis', 'st paul', 'mpls'])
const TOWN_ALIASES: Record<string, string> = { mpls: 'Minneapolis' }
const BEFORE_TOWN = new Set([
  'in',
  'near',
  'around',
  'at',
  'by',
  'from',
  'outside',
  'off',
  'of',
  'to',
  'across',
  'north',
  'south',
  'east',
  'west',
  'northeast',
  'northwest',
  'southeast',
  'southwest',
  'downtown',
  'location',
  'city',
  'town',
  'area',
])
/** A word after a name that makes it a street, a park or a building, not the town. */
const AFTER_STREET = new Set([
  'st',
  'street',
  'ave',
  'av',
  'avenue',
  'rd',
  'road',
  'blvd',
  'boulevard',
  'dr',
  'drive',
  'pkwy',
  'parkway',
  'ln',
  'lane',
  'way',
  'ct',
  'court',
  'cir',
  'circle',
  'trl',
  'trail',
  'hwy',
  'highway',
  'pl',
  'place',
  'ter',
  'terrace',
  'park',
  'lake',
  'river',
  'creek',
  'school',
  'elementary',
  'middle',
  'high',
  'mall',
  'center',
  'hospital',
  'church',
  'library',
  'store',
])

type Found = { value: string; words: string; at: [number, number] }

/**
 * The towns the words place, and the words of every town name of two words or more that they
 * don't, so `Golden Valley` or `Red Wing` never reads as a colour.
 */
function readTowns(text: string, tokens: Token[]): { found: Found[]; names: number[] } {
  const found: Found[] = []
  const names: number[] = []
  for (let i = 0; i < tokens.length; ) {
    let took = 0
    for (let n = Math.min(TOWN_WORDS, tokens.length - i); n >= 1 && took === 0; n--) {
      const phrase = townKey(
        tokens
          .slice(i, i + n)
          .map((t) => t.word)
          .join(' '),
      )
      const name = TOWN_ALIASES[phrase] ?? ownName(phrase)
      if (name === undefined) continue
      const before = tokens[i - 1]?.word
      const after = tokens[i + n]?.word
      const afterNext = tokens[i + n + 1]?.word
      const placed =
        ANYWHERE.has(phrase) ||
        (before !== undefined && BEFORE_TOWN.has(before)) ||
        after === 'mn' ||
        after === 'minnesota'
      // "at Lowry and Penn" is a corner, not a town.
      const corner = (before === 'at' || before === 'on') && after === 'and' && afterNext !== undefined
      if (n > 1) names.push(...range([i, i + n]))
      if (!placed || corner || (after !== undefined && AFTER_STREET.has(after))) continue
      found.push({ value: name, words: span(text, tokens, i, i + n), at: [i, i + n] })
      took = n
    }
    i += took === 0 ? 1 : took
  }
  return { found, names }
}

// Breeds and colours, from the matcher's tables. A few table words are too often something else
// in a post's running words to be read there: a colour ("golden"), a person's or a dog's name
// ("Brittany", and the pet names below) or a place ("Boston").

const BREED_SKIP = new Set(['golden', 'goldie', 'brittany', 'boston', 'chi', 'pom', 'cur', 'bully', 'pyr'])
const MIX_AFTER = new Set(['mix', 'mixed', 'cross', 'x', 'blend', 'mutt'])

function readBreedWords(text: string, tokens: Token[], masked: Set<number>): Found[] {
  const found: Found[] = []
  for (let i = 0; i < tokens.length; ) {
    let took = 0
    for (let n = Math.min(MAX_BREED_PHRASE, tokens.length - i); n >= 1 && took === 0; n--) {
      const range = tokens.slice(i, i + n)
      if (range.some((t, k) => masked.has(i + k) || !/^[a-z']+$/.test(t.word))) continue
      const phrase = range.map((t) => t.word).join(' ')
      if (!isBreedPhrase(phrase)) continue
      if (n === 1 && BREED_SKIP.has(phrase)) continue
      if (phrase === 'pit' && tokens[i - 1]?.word === 'fire') continue
      const mix = MIX_AFTER.has(tokens[i + n]?.word ?? '')
      found.push({ value: mix ? `${phrase} mix` : phrase, words: span(text, tokens, i, i + n), at: [i, i + n] })
      took = n
    }
    i += took === 0 ? 1 : took
  }
  return found
}

/** Colour words that are too often something else in running words: a name, a verb, the dark. */
const COLOR_SKIP = new Set(['dark', 'honey', 'tiger', 'ticked', 'ebony', 'spotted'])
/** A colour word before one of these is the thing's colour, not the dog's. */
const ITEM_AFTER = new Set([
  'collar',
  'collars',
  'harness',
  'leash',
  'lead',
  'tag',
  'tags',
  'bandana',
  'bandanna',
  'sweater',
  'jacket',
  'vest',
  'shirt',
  'hoodie',
  'car',
  'truck',
  'van',
  'suv',
  'jeep',
  'sedan',
  'minivan',
  'pickup',
  'bike',
  'house',
  'home',
  'door',
  'garage',
  'fence',
  'gate',
  'building',
  'barn',
  'shed',
  'hat',
  'cap',
  'bowl',
  'toy',
  'toys',
  'ball',
  'blanket',
  'bed',
  'crate',
  'kennel',
  'carrier',
  'bag',
  'box',
  'sign',
  'light',
  'lights',
  'eye',
  'eyes',
  'eyed',
  'nose',
  'tongue',
  'bow',
  'ribbon',
  'bear',
  'boots',
  'booties',
  'shoes',
  'cone',
])

function readColorWords(text: string, tokens: Token[], masked: Set<number>): Found[] {
  const found: Found[] = []
  for (let i = 0; i < tokens.length; ) {
    let took = 0
    for (let n = Math.min(3, tokens.length - i); n >= 1 && took === 0; n--) {
      const range = tokens.slice(i, i + n)
      if (range.some((_, k) => masked.has(i + k))) continue
      const phrase = range.map((t) => t.word).join(' ')
      if (!isColorPhrase(phrase)) continue
      if (n === 1 && COLOR_SKIP.has(phrase)) continue
      took = n
      if (ITEM_AFTER.has(tokens[i + n]?.word ?? '')) continue
      found.push({ value: phrase, words: span(text, tokens, i, i + n), at: [i, i + n] })
    }
    i += took === 0 ? 1 : took
  }
  return found
}

/** Each value once, in the order first read. */
function distinct(found: Found[]): Found[] {
  const seen = new Set<string>()
  return found.filter((f) => !seen.has(f.value) && seen.add(f.value))
}

// The kind. Phrases that name a kind's word without saying it ("if found, please call", "last
// seen", "missing an eye") are taken out first. A post that still says both lost and found is
// unknown: the saver says which.

const NOT_KIND = [
  /\bif\s+(?:you\s+)?(?:find|found|see|seen|spot|spotted|sighted)\b/g,
  /\blost\s+and\s+found\b/g,
  /\bhelp\s+(?:us\s+|me\s+)?(?:find|bring|get)\b/g,
  /\b(?:not|never|hasn'?t|has\s+not|have\s+not|haven'?t)\s+(?:been\s+)?(?:found|seen)\b/g,
  /\b(?:missing|lost)\s+(?:an?\s+|one\s+|his\s+|her\s+|its\s+|part\s+of\s+(?:an?\s+|his\s+|her\s+|its\s+)?)?(?:eye|leg|tail|ear|tooth|teeth|toe|paw|foot|limb)s?\b/g,
  /\blast\s+seen\b/g,
  /\bfound\s+(?:a\s+|his\s+|her\s+|their\s+)?(?:home|family|owner|owners|forever)\b/g,
]
const LOST =
  /\b(?:lost|missing|ran\s+(?:away|off)|run\s*away|escaped|got\s+(?:out|loose|away)|slipped\s+(?:out|away|(?:her|his|its|the)\s+(?:collar|harness|leash))|bolted|took\s+off)\b/
const FOUND = /\b(?:found|picked\s+up|stray|wandering|showed\s+up|turned\s+up|caught)\b/
const SIGHTING = /\b(?:sighting|sighted|spotted|seen|saw)\b/

function readKind(lower: string): { kind: ReadKind; from?: string; unsure?: string } {
  const plain = NOT_KIND.reduce((t, re) => t.replace(re, ' '), lower.replace(/&/g, ' and '))
  const lost = LOST.exec(plain)?.[0]
  const found = FOUND.exec(plain)?.[0]
  const seen = SIGHTING.exec(plain)?.[0]
  if (lost !== undefined && found !== undefined) return { kind: 'unknown', unsure: `${lost}, ${found}` }
  if (lost !== undefined) return { kind: 'lost', from: lost }
  if (found !== undefined) return { kind: 'found', from: found }
  if (seen !== undefined) return { kind: 'sighting', from: seen }
  return { kind: 'unknown' }
}

// Sex, size and age. Running words name them loosely ("at large", "a little scared"), so a size or
// age word counts only beside a word for a dog; a weight or an age in years counts anywhere.

const DOG_NOUN = new Set([
  'dog',
  'dogs',
  'pup',
  'puppy',
  'boy',
  'girl',
  'male',
  'female',
  'breed',
  'mix',
  'sized',
  'size',
  'pooch',
  'doggo',
  'doggy',
  'doggie',
])

type Answer<T> = { value: T; words: string }

/** One answer, or unknown with the words that disagree. */
function settle<T extends string>(answers: Answer<T>[], unknown: T): { value: T; from?: string; unsure?: string } {
  const values = [...new Set(answers.map((a) => a.value))]
  if (values.length === 0) return { value: unknown }
  const words = [...new Set(answers.map((a) => a.words))].join(', ')
  return values.length === 1 ? { value: values[0] as T, from: words } : { value: unknown, unsure: words }
}

function sexAnswers(lower: string): Answer<Sex>[] {
  const answers: Answer<Sex>[] = []
  for (const m of lower.matchAll(/\b(male|neutered|female|spayed)\b/g)) {
    const w = m[1] as string
    answers.push({ value: w === 'male' || w === 'neutered' ? 'male' : 'female', words: w })
  }
  return answers
}

const SIZE_WORDS: Record<string, Size> = {
  tiny: 'small',
  toy: 'small',
  small: 'small',
  little: 'small',
  medium: 'medium',
  mid: 'medium',
  large: 'large',
  big: 'large',
  huge: 'large',
  giant: 'large',
  xl: 'large',
}

/** A weight in pounds as a size, on the line the shelters' lists use. */
function sizeOfPounds(lb: number): Size {
  return lb < 25 ? 'small' : lb <= 60 ? 'medium' : 'large'
}

function sizeAnswers(lower: string, tokens: Token[], breedAt: Set<number>): Answer<Size>[] {
  const answers: Answer<Size>[] = []
  for (const m of lower.matchAll(/\b(\d{1,3}(?:\.\d)?)\s*(?:-\s*)?(?:lbs?|pounds?)\b/g)) {
    answers.push({ value: sizeOfPounds(Number(m[1])), words: m[0] })
  }
  tokens.forEach((t, i) => {
    const size = SIZE_WORDS[t.word]
    if (size === undefined || tokens[i - 1]?.word === 'at') return
    // "small brindle and white terrier": a few colour words may stand between.
    const near = [1, 2, 3, 4, 5].some((k) => {
      const next = tokens[i + k]
      return next !== undefined && (DOG_NOUN.has(next.word) || breedAt.has(i + k))
    })
    if (near || tokens[i - 1]?.word === 'size') answers.push({ value: size, words: t.word })
  })
  return answers
}

/** An age in years as a band, on the line the shelters' lists use. */
function ageOfYears(years: number): Age {
  if (years < 1) return 'puppy'
  if (years < 3) return 'young'
  if (years < 8) return 'adult'
  return 'senior'
}

const AGE_UNIT_YEARS: Record<string, number> = { week: 1 / 52, month: 1 / 12, year: 1 }

function ageAnswers(lower: string, tokens: Token[]): Answer<Age>[] {
  const answers: Answer<Age>[] = []
  const numbered =
    /\b(\d{1,2}(?:\.\d)?)\s*(?:-\s*)?(weeks?|wks?|months?|mos?|years?|yrs?)(?:\s*(?:-\s*)?old)?\b|\b(\d{1,2})\s*(?:yo|y\/o|y\.o\.)/g
  for (const m of lower.matchAll(numbered)) {
    const unit = (m[2] ?? 'year').replace(/s$/, '')
    const per = unit.startsWith('w') ? 'week' : unit.startsWith('mo') ? 'month' : 'year'
    // "3 years" with no "old" may be how long a dog was owned: only "old", or a puppy's weeks and
    // months, say an age.
    const old = /old$/.test(m[0])
    if (m[2] !== undefined && per === 'year' && !old) continue
    // "3 weeks ago", "missing for 2 months", "since 5 weeks": how long the dog is gone, not its age.
    const after = lower.slice(m.index + m[0].length)
    if (!old && (/^\s*ago\b/.test(after) || /\b(?:for|since|past|last|in|over)\s+$/.test(lower.slice(0, m.index))))
      continue
    answers.push({ value: ageOfYears(Number(m[1] ?? m[3]) * (AGE_UNIT_YEARS[per] ?? 1)), words: m[0] })
  }
  tokens.forEach((t, i) => {
    const next = tokens[i + 1]?.word
    if ((t.word === 'puppy' || t.word === 'pup') && next !== 'cut' && next !== 'mill') {
      answers.push({ value: 'puppy', words: t.word })
    } else if (t.word === 'senior' || t.word === 'elderly') {
      if (next !== 'citizen' && next !== 'center' && next !== 'living') answers.push({ value: 'senior', words: t.word })
    } else if (t.word === 'young' && next !== undefined && DOG_NOUN.has(next)) {
      answers.push({ value: 'young', words: `young ${next}` })
    }
  })
  return answers
}

// Species: a word for a dog or a breed says dog; a word for a cat, with no word for a dog, says
// another animal. A post that names both and no breed is unknown ("good with cats").

const DOG_WORD = /\b(?:dogs?|dogg(?:y|ie)|pupp(?:y|ies)|pups?|pooch|canine|k9)\b/
const CAT_WORD = /\b(?:cats?|kittens?|kitty|feline)\b/
const CATS_ASIDE = /\b(?:with|around|near|chases?|likes?|loves?|hates?|no|other)\s+(?:other\s+)?cats?\b/g

function readSpecies(lower: string, breeds: Found[]): { value: Species; from?: string; unsure?: string } {
  const dog = DOG_WORD.exec(lower)?.[0]
  const cat = CAT_WORD.exec(lower.replace(CATS_ASIDE, ' '))?.[0]
  if (breeds.length > 0) return { value: 'dog', from: (breeds[0] as Found).words }
  if (dog !== undefined && cat !== undefined) return { value: 'unknown', unsure: `${dog}, ${cat}` }
  if (dog !== undefined) return { value: 'dog', from: dog }
  if (cat !== undefined) return { value: 'other', from: cat }
  return { value: 'unknown' }
}

// Days. A day is read from a date ("12/14", "Dec 14", "2026-12-14"), a word ("yesterday") or a
// weekday after "on", "since" and the like, and always counted on Minnesota's calendar. A day after
// today is not the day a dog went missing (a hold date, a vet visit), so it is left out.

const MN_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The day `now` falls on in Minnesota, as `YYYY-MM-DD`. */
export function minnesotaDay(now: Instant): CalendarDate {
  return MN_DAY.format(new Date(now))
}

const DAY_MS = 24 * 60 * 60 * 1000
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const BEFORE_WEEKDAY = new Set([
  'on',
  'since',
  'lost',
  'last',
  'this',
  'past',
  'found',
  'seen',
  'missing',
  'early',
  'late',
])
const AFTER_WEEKDAY = new Set(['night', 'morning', 'afternoon', 'evening'])

const dayText = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * A month and day as the latest such day not after today. One up to 30 days ahead is a day still
 * to come (a hold date) and is not read; one further ahead is last year's.
 */
function pastDay(todayMs: number, month: number, day: number, year: number | null): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const todayYear = new Date(todayMs).getUTCFullYear()
  const at = (y: number) => {
    const ms = Date.UTC(y, month - 1, day)
    return new Date(ms).getUTCDate() === day ? ms : null
  }
  if (year !== null) {
    const ms = at(year < 100 ? 2000 + year : year)
    return ms !== null && ms <= todayMs ? ms : null
  }
  const ms = at(todayYear)
  if (ms === null) return null
  if (ms <= todayMs) return ms
  if (ms - todayMs <= 30 * DAY_MS) return null
  return at(todayYear - 1)
}

function dayAnswers(text: string, tokens: Token[], now: Instant): Answer<string>[] {
  const today = minnesotaDay(now)
  const todayMs = Date.parse(`${today}T00:00:00.000Z`)
  const answers: Answer<string>[] = []
  const add = (ms: number | null, words: string) => {
    if (ms !== null && ms <= todayMs) answers.push({ value: dayText(ms), words })
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    add(pastDay(todayMs, Number(m[2]), Number(m[3]), Number(m[1])), m[0])
  }
  for (const m of text.matchAll(/(?<![\d/-])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?(?![\d/-])/g)) {
    const month = Number(m[1])
    const day = Number(m[2])
    // "1/2 lab, 3/4 husky": a fraction, not a day.
    if (m[3] === undefined && day <= 4 && month < day) continue
    add(pastDay(todayMs, month, day, m[3] === undefined ? null : Number(m[3])), m[0])
  }
  const monthName =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/gi
  for (const m of text.matchAll(monthName)) {
    const month = MONTHS.indexOf((m[1] as string).toLowerCase().slice(0, 3)) + 1
    add(pastDay(todayMs, month, Number(m[2]), m[3] === undefined ? null : Number(m[3])), m[0])
  }
  const lower = text.toLowerCase()
  for (const m of lower.matchAll(/\b(today|tonight|this\s+(?:morning|afternoon|evening))\b/g)) add(todayMs, m[0])
  for (const m of lower.matchAll(/\b(yesterday|last\s+night)\b/g)) add(todayMs - DAY_MS, m[0])
  const todayDow = new Date(todayMs).getUTCDay()
  tokens.forEach((t, i) => {
    const dow = WEEKDAYS.indexOf(t.word)
    if (dow < 0) return
    const before = tokens[i - 1]?.word
    const after = tokens[i + 1]?.word
    if (!(before !== undefined && BEFORE_WEEKDAY.has(before)) && !(after !== undefined && AFTER_WEEKDAY.has(after))) {
      return
    }
    add(todayMs - ((todayDow - dow + 7) % 7) * DAY_MS, span(text, tokens, i, i + 1))
  })
  return answers
}

// Places (#108): where the dog was, finer than its town, as a place's words. A block ("3400 block
// of Example Ave N"), two cross streets ("Elm St and 3rd Ave", "at Lowry and Penn"), or one street
// or landmark after "on", "near" and the like. A house number never stays: "3412 Example Ave N" is
// given as "3400 block of Example Ave N", since the number may be someone's home (ADR-0003). Two
// places that disagree leave it empty: a wrong place ranks worse than none. Only names written
// with a capital, or numbered streets, are read, so running words never make a street.

type Word = { text: string; lower: string; start: number; end: number }

function placeWords(text: string): Word[] {
  const words: Word[] = []
  for (const m of text.matchAll(/\d+(?:st|nd|rd|th)\b|\d+|[A-Za-z]+(?:['’][A-Za-z]+)*|&|[.,;:!?()/\n]/gi)) {
    words.push({ text: m[0], lower: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length })
  }
  return words
}

const STREET_SUFFIX = new Set([
  'st',
  'street',
  'ave',
  'av',
  'avenue',
  'rd',
  'road',
  'blvd',
  'boulevard',
  'dr',
  'drive',
  'pkwy',
  'parkway',
  'ln',
  'lane',
  'way',
  'ct',
  'court',
  'cir',
  'circle',
  'trl',
  'trail',
  'pl',
  'place',
  'ter',
  'terrace',
])
const SHORT_DIRECTION = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'])
const LONG_DIRECTION = new Set(['north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest'])
/** A road named by its number: "Hwy 12", "Highway 61", "County Road 42", "I-94". */
const NUMBERED_ROAD = new Set(['hwy', 'highway', 'route', 'rte', 'interstate', 'i', 'cr', 'us'])
/** A place word ends one of these: "Zorbulon Park", "Lake Quindle", "Elm Creek". */
const LANDMARK = new Set([
  'park',
  'lake',
  'creek',
  'river',
  'pond',
  'beach',
  'school',
  'elementary',
  'library',
  'mall',
  'center',
  'centre',
  'church',
  'playground',
  'cemetery',
  'college',
  'university',
  'apartments',
  'woods',
  'preserve',
  'reserve',
])
/** Words that are never part of a street's or a landmark's name, though written with a capital. */
const NOT_A_NAME = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'at',
  'on',
  'in',
  'of',
  'off',
  'by',
  'to',
  'from',
  'near',
  'around',
  'along',
  'across',
  'behind',
  'between',
  'outside',
  'corner',
  'intersection',
  'lost',
  'found',
  'missing',
  'stray',
  'seen',
  'spotted',
  'sighting',
  'last',
  'dog',
  'dogs',
  'puppy',
  'male',
  'female',
  'please',
  'help',
  'call',
  'text',
  'contact',
  'reward',
  'if',
  'my',
  'our',
  'his',
  'her',
  'he',
  'she',
  'it',
  'we',
  'i',
  'is',
  'was',
  'has',
  'have',
  'this',
  'that',
  'today',
  'yesterday',
  'tonight',
  'very',
  'friendly',
  'sweet',
  'shy',
  'animal',
  'humane',
  'society',
  'shelter',
  'rescue',
  'control',
  'care',
  'services',
  'vet',
  'clinic',
  'hospital',
  ...WEEKDAYS,
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
])
/**
 * Words before a street or a landmark that say it is where the dog was. Not "from": "seen from
 * Example Ave" is where the person stood.
 */
const PLACE_BEFORE = new Set([
  'on',
  'near',
  'at',
  'off',
  'along',
  'by',
  'around',
  'of',
  'to',
  'down',
  'up',
  'across',
  'crossing',
  'onto',
  'toward',
  'towards',
  'behind',
  'outside',
  'location',
  'where',
  'area',
  ':',
])
/** Before two streets named with no "St" or "Ave": "at Lowry and Penn", "corner of Elm and Oak". */
const CORNER_BEFORE = new Set(['at', 'on', 'near', 'off', 'around', 'of'])

const isOrdinal = (w: Word) => /^\d+(?:st|nd|rd|th)$/i.test(w.text)
const isDigits = (w: Word | undefined) => w !== undefined && /^\d+$/.test(w.text)
/** A word of a street's or a landmark's name: a word with a capital, or "38th". Never "Jo's". */
const isName = (w: Word | undefined): w is Word =>
  w !== undefined &&
  !NOT_A_NAME.has(w.lower) &&
  (isOrdinal(w) || (/^[A-Z][A-Za-z]*(?:['’][A-Za-z]+)?$/.test(w.text) && !/['’]s$/i.test(w.text)))
const isSuffix = (w: Word | undefined) => w !== undefined && STREET_SUFFIX.has(w.lower)
const isDirection = (w: Word | undefined) =>
  w !== undefined && (SHORT_DIRECTION.has(w.text) || (LONG_DIRECTION.has(w.lower) && /^[A-Z]/.test(w.text)))

type Street = { from: number; to: number; text: string; suffix: boolean; names: string }

function streetOf(text: string, words: Word[], from: number, to: number, suffix: boolean, names: string): Street {
  const said = text
    .slice((words[from] as Word).start, (words[to - 1] as Word).end)
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
  return { from, to, text: said, suffix, names }
}

/** A numbered road starting at `i`: "Hwy 12", "County Road 42", "I-94". */
function numberedRoadAt(text: string, words: Word[], i: number): Street | null {
  const w = words[i]
  if (w === undefined) return null
  if (w.lower === 'county' && (words[i + 1]?.lower === 'road' || words[i + 1]?.lower === 'rd')) {
    return isDigits(words[i + 2]) ? streetOf(text, words, i, i + 3, true, '') : null
  }
  if (!NUMBERED_ROAD.has(w.lower) || !/^[A-Z]/.test(w.text) || !isDigits(words[i + 1])) return null
  if ((words[i + 1]?.text.length ?? 0) > 3) return null
  return streetOf(text, words, i, i + 2, true, '')
}

/** The street that starts at `i`: a direction, one to three name words, its "St" and a direction. */
function streetAt(text: string, words: Word[], i: number): Street | null {
  const road = numberedRoadAt(text, words, i)
  if (road !== null) return road
  let k = i
  if (isDirection(words[k]) && isName(words[k + 1])) k++
  const first = k
  while (k - first < 3 && isName(words[k]) && !isSuffix(words[k])) k++
  // "St" may start a name ("St Anthony Pkwy") but ends one otherwise.
  if (k === first && isName(words[k]) && isSuffix(words[k]) && isName(words[k + 1])) {
    k++
    while (k - first < 3 && isName(words[k]) && !isSuffix(words[k])) k++
  }
  if (k === first) return null
  const names = words
    .slice(first, k)
    .map((w) => w.lower)
    .join(' ')
  const suffix = isSuffix(words[k])
  if (suffix) {
    k++
    if (words[k]?.text === '.') k++
    if (isDirection(words[k])) k++
  }
  return streetOf(text, words, i, k, suffix, names)
}

/** The street that ends just before `end`, read backwards: for the first of two cross streets. */
function streetBefore(text: string, words: Word[], end: number): Street | null {
  let k = end - 1
  if (isDirection(words[k]) && (isSuffix(words[k - 1]) || (words[k - 1]?.text === '.' && isSuffix(words[k - 2])))) k--
  if (words[k]?.text === '.' && isSuffix(words[k - 1])) k--
  if (isDigits(words[k])) {
    for (const from of [k - 2, k - 1]) {
      const road = numberedRoadAt(text, words, from)
      if (road !== null && road.to === end) return road
    }
    return null
  }
  const suffix = isSuffix(words[k]) && isName(words[k - 1])
  if (suffix) k--
  const last = k
  while (last - k < 3 && isName(words[k]) && !isSuffix(words[k])) k--
  if (k === last) return null
  if (isDirection(words[k])) k--
  const names = words
    .slice(k + 1, last + 1)
    .map((w) => w.lower)
    .join(' ')
  return streetOf(text, words, k + 1, end, suffix, names)
}

/**
 * Two streets named with no "St" or "Ave" are read only as one or two words each, neither a colour
 * nor a breed ("at Black and Tan"), and not both towns ("near Blaine and Anoka").
 */
const plainCorner = (a: Street, b: Street) =>
  [a, b].every((s) => s.names.split(' ').length <= 2 && !isColorPhrase(s.names) && !isBreedPhrase(s.names)) &&
  !(findTown(a.names) !== null && findTown(b.names) !== null)

/** Next to a digit, a dash, a slash or a "#": part of a phone number, a date or an id. */
function inNumber(text: string, w: Word): boolean {
  return /[\d\-/#$.]/.test(text.charAt(w.start - 1)) || /^[-/]\d|^\.\d/.test(text.slice(w.end, w.end + 2))
}

/** "3412" → "3400 block of"; under 100 the street alone. */
const blockOf = (n: number, street: string) => (n < 100 ? street : `${Math.floor(n / 100) * 100} block of ${street}`)

/**
 * A place's words with each house number given as its block, by the rule the reader uses
 * (ADR-0003): "3412 Example Ave N, Minneapolis" is "3400 block of Example Ave N, Minneapolis". For a
 * place a person typed or a pound's list gave, before it is kept or written to anyone.
 */
export function blockOfPlace(place: string): string {
  const words = placeWords(place)
  let out = ''
  let last = 0
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as Word
    if (!isDigits(w) || w.text.length > 6 || inNumber(place, w) || words[i + 1]?.lower === 'block') continue
    const s = streetAt(place, words, i + 1)
    if (s === null || !s.suffix) continue
    out += place.slice(last, w.start) + blockOf(Number(w.text), s.text)
    last = (words[s.to - 1] as Word).end
    i = s.to - 1
  }
  return out + place.slice(last)
}

type Place = { value: string; from: number; to: number }

function readPlaces(text: string, words: Word[]): Place[] {
  const found: Place[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as Word
    // A block, or a house number given as its block.
    if (isDigits(w) && w.text.length <= 6 && !inNumber(text, w)) {
      if (words[i + 1]?.lower === 'block' && words[i + 2]?.lower === 'of') {
        const s = streetAt(text, words, i + 3)
        if (s !== null) found.push({ value: blockOf(Number(w.text), s.text), from: i, to: s.to })
        continue
      }
      const s = streetAt(text, words, i + 1)
      if (s?.suffix) found.push({ value: blockOf(Number(w.text), s.text), from: i, to: s.to })
      continue
    }
    // Two cross streets.
    if (w.lower === 'and' || w.text === '&') {
      const a = streetBefore(text, words, i)
      const b = streetAt(text, words, i + 1)
      if (a === null || b === null || /^['’]s\b/.test(text.slice(words[b.to - 1]?.end ?? 0))) continue
      if (words[b.to]?.text.match(/^['’]/)) continue
      const named = a.suffix || b.suffix
      const before = words[a.from - 1]?.lower ?? ''
      const corner =
        CORNER_BEFORE.has(before) &&
        (before !== 'of' || /^(?:corner|intersection)$/.test(words[a.from - 2]?.lower ?? ''))
      if ((!named && (!corner || !plainCorner(a, b))) || a.names === b.names) continue
      found.push({ value: `${a.text} and ${b.text}`, from: a.from, to: b.to })
      continue
    }
    // One street, or a landmark, after a word that places it, or as a line of its own words: a
    // post's location line ("Example St, Saint Paul").
    const lineStart = i === 0 || words[i - 1]?.text === '\n'
    if ((PLACE_BEFORE.has(w.lower) && (w.text !== ':' || i > 0)) || lineStart) {
      const at = lineStart && !PLACE_BEFORE.has(w.lower) ? i : words[i + 1]?.lower === 'the' ? i + 2 : i + 1
      const s = streetAt(text, words, at)
      if (s === null) continue
      const lastWord = (words[s.to - 1] as Word).lower
      const landmark = !s.suffix && s.names.includes(' ') && (LANDMARK.has(lastWord) || s.names.startsWith('lake '))
      if ((s.suffix || landmark) && findTown(s.names) === null) found.push({ value: s.text, from: at, to: s.to })
    }
  }
  // A place inside another (the "Elm St" of "Elm St and 3rd Ave") is part of it.
  const outer = found.filter(
    (p) => !found.some((q) => q !== p && q.from <= p.from && p.to <= q.to && q.to - q.from > p.to - p.from),
  )
  const seen = new Set<string>()
  return outer.filter((p) => {
    const key = p.value.toLowerCase().replace(/[.]/g, '')
    return !seen.has(key) && seen.add(key)
  })
}

// Postal codes: a five-digit code the codes table holds, so a stray number seldom reads as one.
// Not a house number (a code followed by a street), and not an id ("ID 55123", "#55123").

let zipCodes: Set<string> | null = null
const isZip = (code: string) => {
  zipCodes ??= new Set(ZIP_ROWS.map((r) => r[0]))
  return zipCodes.has(code)
}

function readZips(text: string, words: Word[]): Found[] {
  const found: Found[] = []
  words.forEach((w, i) => {
    if (!/^\d{5}$/.test(w.text) || !isZip(w.text)) return
    if (/[\d\-/#$.]/.test(text.charAt(w.start - 1)) || /^\.\d|^\d|^\/\d/.test(text.slice(w.end, w.end + 2))) return
    // "55412-1234" keeps its first five; any other dash after it is a phone's or an id's.
    if (/^-\d/.test(text.slice(w.end, w.end + 2)) && !/^-\d{4}(?!\d)/.test(text.slice(w.end))) return
    if (NOT_ZIP_BEFORE.has(words[i - 1]?.lower ?? '')) return
    if (streetAt(text, words, i + 1)?.suffix) return
    found.push({ value: w.text, words: w.text, at: [i, i + 1] })
  })
  return found
}

const STATE_WORD = /^(?:mn|minn|minnesota|wi|wisconsin|ia|iowa|nd|sd)\.?$/i

/**
 * The word a place's own code stands at: the first five digits after it on its line, with only its
 * town or its state between ("Elm St and Oak Ave, Minneapolis MN 55409"). Null when anything else
 * stands between, such as a vet's name or the next sentence.
 */
function codeAfter(text: string, words: Word[], place: Place): number | null {
  const end = (words[place.to - 1] as Word).end
  for (let k = place.to; k < words.length; k++) {
    const w = words[k] as Word
    if (w.text === '\n') return null
    if (!/^\d{5}$/.test(w.text)) continue
    const between = text.slice(end, w.start).replace(/^[\s,.(]+|[\s,(]+$/g, '')
    return between === '' || STATE_WORD.test(between) || findTown(between) !== null ? k : null
  }
  return null
}

// Marks (#108): the phrases that name a telling mark (a white patch, a scar, a collar, a tag), kept
// as the post wrote them. A phrase that holds a phone number, an email or web address, a house
// number, a contact word ("call", "text"), a name word ("named", "answers to", "tag says") or a
// word with a capital that may be a name is left out, so the line never carries a name or a way
// to reach anyone.

const MARK_PHRASE = [
  /\b(?:patch(?:es)?|spots?|blaze|bib|socks|stockings|freckles?|freckled|markings?|scars?|scarred|moles?|warts?|lumps?|tattoo(?:ed)?|collar|harness|tags?|microchip(?:ped)?|chipped|limp(?:s|ing)?)\b/,
  /\b(?:white|pink|black|brown|grey|gray|tan|blonde?)\s+(?:chest|toes?|paws?|feet|tips?|star|stripe|muzzle|nose|face|belly|ring|socks?)\b/,
  /\b(?:blue|amber|green|hazel|odd|mismatched|cloudy|one)\s+eyes?\b/,
  /\b(?:docked|curly|curled|bob|bobbed|stub|stubby|no)\s+tail\b|\btail\s+(?:is\s+)?(?:docked|curled|missing)\b/,
  /\b(?:cropped|floppy|torn|notched|nicked|clipped|one)\s+ears?\b|\bears?\s+(?:are\s+|is\s+)?(?:cropped|torn|notched)\b/,
]
/** Phrases with a mark's word that say nothing about the dog's look. */
const NOT_MARK = [
  /\bslipped\s+(?:out\s+of\s+)?(?:her|his|its|the|a|their)\s+(?:collar|harness|leash)\b/g,
  /\bspotted\b/g,
  /\b(?:license|licence)\s+plate\b/g,
]
const CONTACT =
  /\b(?:call|calls|calling|text|texts|txt|contact|message|msg|dm|pm|inbox|e-?mail|phone|cell|reach|reward)\b/
const NAME_WORDS =
  /\b(?:name|named|names|answers?\s+to|goes\s+by|responds?\s+to|called|says|reads|engraved|owner|owners)\b/
const PHONE_SHAPE = /\d{3}\)?[-.\s]*\d{3}[-.\s]\d{4}|\b\d{3}[-.]\d{4}\b/
/** Seven or more digits in a row, with separators between them or not: a phone, a chip or an id. */
const LONG_NUMBER = /\d(?:[\s()./-]*\d){6}/
/** First words a phrase about a dog's look starts with. Any other capital may be a name. */
const PLAIN_START = new Set([
  'a',
  'an',
  'the',
  'he',
  'she',
  'it',
  'his',
  'her',
  'has',
  'had',
  'have',
  'with',
  'without',
  'wearing',
  'wears',
  'no',
  'not',
  'very',
  'some',
  'both',
  'one',
  'two',
  'three',
  'four',
  'all',
  'small',
  'big',
  'large',
  'little',
  'short',
  'long',
  'curly',
  'docked',
  'cropped',
  'floppy',
  'torn',
  'missing',
  'distinctive',
  'distinguishing',
  'markings',
  'marks',
  'scar',
  'collar',
  'harness',
  'tag',
  'tags',
  'microchipped',
  'chipped',
  'spayed',
  'neutered',
  'male',
  'female',
  'red',
  'pink',
  'purple',
  'orange',
  'green',
  'yellow',
])

function isMarkPhrase(phrase: string): boolean {
  const lower = NOT_MARK.reduce((t, re) => t.replace(re, ' '), phrase.toLowerCase())
  if (!MARK_PHRASE.some((re) => re.test(lower)) && readMarks(phrase).length === 0) return false
  if (CONTACT.test(lower) || NAME_WORDS.test(lower) || PHONE_SHAPE.test(phrase) || LONG_NUMBER.test(phrase)) {
    return false
  }
  if (/@|https?:|www\.|\.com\b/i.test(phrase) || /\b\d{1,6}\s+[A-Z]/.test(phrase)) return false
  const words = phrase.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? []
  return words.every((w, i) => {
    if (!/^[A-Z]/.test(w)) return true
    const lower = w.toLowerCase()
    const known = isColorPhrase(lower) || isBreedPhrase(lower)
    return i === 0 ? known || PLAIN_START.has(lower) : known
  })
}

/** The mark phrases, sentence by sentence, joined as one line. Null when none. */
function readMarkLine(text: string): string | null {
  const sentences: string[] = []
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const kept = sentence
      .split(/\s*[,;]\s*|\s+[-–—]\s+/)
      .map((p) => p.trim().replace(/[.!?]+$/, ''))
      .filter((p) => p !== '' && p.length <= 200 && isMarkPhrase(p))
    if (kept.length > 0) sentences.push(`${kept.join(', ')}.`)
  }
  const line = sentences.join(' ')
  return line === '' ? null : line.slice(0, 500)
}

/**
 * Reads one post's words at `now` (the caller's clock, for words such as "yesterday"). Every field
 * it can't read for certain is unknown.
 */
export function readPost(text: string, now: Instant): PostRead {
  const tokens = tokenize(text)
  const lower = text.toLowerCase()
  const from: PostRead['from'] = {}
  const unsure: PostRead['unsure'] = {}

  const read = readTowns(text, tokens)
  const towns = distinct(read.found)
  const masked = new Set([...read.found.flatMap((t) => range(t.at)), ...read.names])
  const breeds = distinct(readBreedWords(text, tokens, masked))
  const breedAt = new Set(breeds.flatMap((b) => range(b.at)))
  for (const i of breedAt) masked.add(i)
  const colors = distinct(readColorWords(text, tokens, masked))

  let town: string | null = null
  if (towns.length === 1) {
    town = (towns[0] as Found).value
    from.town = (towns[0] as Found).words
  } else if (towns.length > 1) unsure.town = towns.map((t) => t.words).join(', ')
  if (breeds.length > 0) from.breeds = breeds.map((b) => b.words).join(', ')
  if (colors.length > 0) from.colors = colors.map((c) => c.words).join(', ')

  const kind = readKind(lower)
  if (kind.from !== undefined) from.kind = kind.from
  if (kind.unsure !== undefined) unsure.kind = kind.unsure

  const fields = {
    sex: settle(sexAnswers(lower), 'unknown' as Sex),
    size: settle(sizeAnswers(lower, tokens, breedAt), 'unknown' as Size),
    age: settle(ageAnswers(lower, tokens), 'unknown' as Age),
    day: settle(dayAnswers(text, tokens, now), ''),
  }
  for (const [name, f] of Object.entries(fields) as [ReadField, { from?: string; unsure?: string }][]) {
    if (f.from !== undefined) from[name] = f.from
    if (f.unsure !== undefined) unsure[name] = f.unsure
  }
  const species = readSpecies(lower, breeds)
  if (species.from !== undefined) from.species = species.from
  if (species.unsure !== undefined) unsure.species = species.unsure

  const words = placeWords(text)
  const places = readPlaces(text, words)
  let place: string | null = null
  if (places.length === 1) {
    place = (places[0] as Place).value
    // A house number never shows, even as what the place was read from.
    from.place = place
  } else if (places.length > 1) unsure.place = places.map((p) => p.value).join('; ')
  // A code is read from the place only (ADR-0013 point 5): a pound's or a vet's code elsewhere in
  // the words is not where the dog was, and with no place there is no code.
  const at = place === null ? null : codeAfter(text, words, places[0] as Place)
  const zip = at === null ? null : (readZips(text, words).find((z) => z.at[0] === at)?.value ?? null)
  if (zip !== null) from.zip = zip
  const marks = readMarkLine(text)
  if (marks !== null) from.marks = marks

  return {
    kind: kind.kind,
    species: species.value,
    traits: {
      breeds: breeds.map((b) => b.value).slice(0, 20),
      colors: colors.map((c) => c.value).slice(0, 20),
      size: fields.size.value,
      sex: fields.sex.value,
      age: fields.age.value,
    },
    town,
    day: fields.day.value === '' ? null : fields.day.value,
    place,
    zip,
    marks,
    from,
    unsure,
  }
}

function range([from, to]: [number, number]): number[] {
  return Array.from({ length: to - from }, (_, k) => from + k)
}

// One field of a saved post, given on its own ("male", "large", "2 years"): read the same way, but
// with no need for a word for a dog beside it.

/** "male", "neutered male", "F" → the sex; anything else, or both, is unknown. */
export function sexOfField(value: string): Sex {
  const v = value.trim().toLowerCase()
  if (v === 'm' || v === 'boy') return 'male'
  if (v === 'f' || v === 'girl') return 'female'
  return settle(sexAnswers(v), 'unknown' as Sex).value
}

/** "large", "XL", "45 lbs" → the size; anything else, or two sizes, is unknown. */
export function sizeOfField(value: string): Size {
  const v = value.trim().toLowerCase()
  const answers: Answer<Size>[] = []
  for (const m of v.matchAll(/\b(\d{1,3}(?:\.\d)?)\s*(?:-\s*)?(?:lbs?|pounds?)\b/g)) {
    answers.push({ value: sizeOfPounds(Number(m[1])), words: m[0] })
  }
  for (const t of tokenize(v)) {
    const size = SIZE_WORDS[t.word] ?? (t.word === 'med' ? 'medium' : undefined)
    if (size !== undefined) answers.push({ value: size, words: t.word })
  }
  if (/\bextra\s+large\b/.test(v)) answers.push({ value: 'large', words: 'extra large' })
  return settle(answers, 'unknown' as Size).value
}

/** "puppy", "senior", "2 years", "8 months" → the age band; anything else, or two, is unknown. */
export function ageOfField(value: string): Age {
  const v = value.trim().toLowerCase()
  const bare = /^(\d{1,2}(?:\.\d)?)$/.exec(v)
  if (bare !== null) return ageOfYears(Number(bare[1]))
  const answers: Answer<Age>[] = []
  for (const m of v.matchAll(/\b(\d{1,2}(?:\.\d)?)\s*(?:-\s*)?(weeks?|wks?|months?|mos?|years?|yrs?)\b/g)) {
    const unit = m[2] as string
    const per = unit.startsWith('w') ? 'week' : unit.startsWith('mo') ? 'month' : 'year'
    answers.push({ value: ageOfYears(Number(m[1]) * (AGE_UNIT_YEARS[per] ?? 1)), words: m[0] })
  }
  const WORDS: Record<string, Age> = {
    puppy: 'puppy',
    pup: 'puppy',
    baby: 'puppy',
    young: 'young',
    juvenile: 'young',
    adolescent: 'young',
    adult: 'adult',
    mature: 'adult',
    senior: 'senior',
    old: 'senior',
    older: 'senior',
    elderly: 'senior',
    geriatric: 'senior',
  }
  // "young adult" is young.
  const words = tokenize(v).map((t) => t.word)
  for (const [i, w] of words.entries()) {
    if (w === 'adult' && words[i - 1] === 'young') continue
    const age = WORDS[w]
    if (age !== undefined && !(w === 'old' && /\d/.test(v))) answers.push({ value: age, words: w })
  }
  return settle(answers, 'unknown' as Age).value
}
