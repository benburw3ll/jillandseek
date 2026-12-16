// The matcher's word tables (#19): breed words to breed families, with mixes and look-alikes, and
// colour words to colour families. Breed and colour words are stored as posted (ADR-0005), so
// every synonym lives here and nothing is rewritten when a post is collected. A word the tables
// don't know is unknown: it is never compared, so it never lowers a score.
//
// The breed words cover two ways of writing. An owner writes "pit mix", "frenchie" or "blue
// heeler". A shelter's software writes "pit bull terrier", "german shepherd dog", "chihuahua -
// smooth coated" or "maltese and poodle - miniature". Both must land in the same family.

/** Each breed family with the words posts use for it. The family's name is how a reason names it. */
const BREED_FAMILIES: Record<string, readonly string[]> = {
  // Retrievers.
  Labrador: ['labrador', 'labrador retriever', 'lab', 'labs', 'labradore', 'labordor'],
  'Golden Retriever': ['golden retriever', 'golden', 'goldie'],
  'Flat-Coated Retriever': ['flat coated retriever', 'flat coat', 'flatcoat'],
  'Chesapeake Bay Retriever': ['chesapeake bay retriever', 'chesapeake', 'chessie'],
  // Shepherds and herding dogs.
  'German Shepherd': [
    'german shepherd',
    'german shepard',
    'german sheperd',
    'german shepperd',
    'shepherd',
    'shepard',
    'sheperd',
    'gsd',
    'alsatian',
    'king shepherd',
    'white shepherd',
  ],
  'Belgian Malinois': ['belgian malinois', 'malinois', 'belgian shepherd', 'belgian tervuren', 'tervuren'],
  'Dutch Shepherd': ['dutch shepherd'],
  // Named on its own so its 'shepherd' is not read as a German Shepherd.
  'English Shepherd': ['english shepherd'],
  'Australian Shepherd': ['australian shepherd', 'aussie', 'aussie shepherd', 'miniature american shepherd'],
  'Australian Cattle Dog': [
    'australian cattle dog',
    'cattle dog',
    'heeler',
    'blue heeler',
    'red heeler',
    'queensland heeler',
    'texas heeler',
  ],
  'Border Collie': ['border collie', 'collie'],
  Collie: ['collie', 'rough collie', 'smooth collie', 'collie rough', 'collie smooth'],
  'Shetland Sheepdog': ['shetland sheepdog', 'sheltie'],
  'Old English Sheepdog': ['old english sheepdog', 'sheepdog'],
  Corgi: ['corgi', 'corgie', 'pembroke welsh corgi', 'cardigan welsh corgi', 'welsh corgi', 'pembroke'],
  // Northern dogs.
  Husky: ['husky', 'huskey', 'huskie', 'siberian husky', 'sibe', 'alaskan husky', 'malamute', 'alaskan malamute'],
  Akita: ['akita', 'akita inu', 'american akita'],
  'Shiba Inu': ['shiba inu', 'shiba'],
  Samoyed: ['samoyed'],
  'American Eskimo': ['american eskimo', 'eskimo', 'eskie', 'spitz'],
  Pomeranian: ['pomeranian', 'pom'],
  'Chow Chow': ['chow chow', 'chow'],
  Elkhound: ['norwegian elkhound', 'elkhound'],
  // Bully breeds and mastiffs.
  'Pit Bull': [
    'pit bull',
    'pitbull',
    'pittbull',
    'pitt bull',
    'pittie',
    'pitty',
    'pibble',
    'pit',
    'pitt',
    'pit bull terrier',
    'american pit bull terrier',
    'american pit bull',
    'apbt',
    'staffordshire terrier',
    'american staffordshire terrier',
    'staffordshire bull terrier',
    'staffordshire',
    'amstaff',
    'staffy',
    'staffie',
    'bully',
    'american bully',
    'bully breed',
  ],
  'American Bulldog': ['american bulldog'],
  Bulldog: ['bulldog', 'english bulldog', 'british bulldog', 'olde english bulldogge', 'bulldogge'],
  'French Bulldog': ['french bulldog', 'frenchie', 'frenchy'],
  'Boston Terrier': ['boston terrier', 'boston'],
  'Bull Terrier': ['bull terrier'],
  Boxer: ['boxer'],
  Mastiff: ['mastiff', 'mastif', 'english mastiff', 'bullmastiff', 'bull mastiff', 'neapolitan mastiff'],
  'Cane Corso': ['cane corso', 'corso', 'italian mastiff'],
  'Presa Canario': ['presa canario', 'presa', 'perro de presa canario', 'dogo canario'],
  'Dogo Argentino': ['dogo argentino', 'dogo'],
  'Great Dane': ['great dane', 'dane'],
  Rottweiler: ['rottweiler', 'rottweiller', 'rotweiler', 'rottie', 'rott'],
  Doberman: ['doberman', 'dobermann', 'doberman pinscher', 'dobie'],
  // Small companions.
  Chihuahua: ['chihuahua', 'chihuaha', 'chiuahua', 'chiwawa', 'chi'],
  Dachshund: [
    'dachshund',
    'daschund',
    'dachsund',
    'dashund',
    'doxie',
    'doxy',
    'wiener dog',
    'weiner dog',
    'sausage dog',
  ],
  'Miniature Pinscher': ['miniature pinscher', 'min pin', 'minpin'],
  Poodle: ['poodle'],
  Maltese: ['maltese'],
  Bichon: ['bichon', 'bichon frise'],
  Havanese: ['havanese'],
  'Shih Tzu': ['shih tzu', 'shihtzu', 'shitzu', 'shi tzu'],
  'Lhasa Apso': ['lhasa apso', 'lhasa'],
  Pekingese: ['pekingese', 'pekinese', 'peke'],
  Pug: ['pug'],
  Papillon: ['papillon'],
  Cavalier: ['cavalier king charles spaniel', 'king charles spaniel', 'cavalier'],
  'Italian Greyhound': ['italian greyhound'],
  // Terriers.
  Yorkie: ['yorkie', 'yorki', 'yorkshire terrier'],
  'Jack Russell': [
    'jack russell',
    'jack russell terrier',
    'jack russel',
    'parson russell terrier',
    'jack parson russell terrier',
    'russell terrier',
    'jrt',
  ],
  'Rat Terrier': ['rat terrier'],
  'Fox Terrier': ['fox terrier', 'toy fox terrier'],
  Schnauzer: ['schnauzer', 'schnauser'],
  Westie: ['west highland white terrier', 'west highland terrier', 'westie'],
  'Cairn Terrier': ['cairn terrier', 'cairn'],
  'Scottish Terrier': ['scottish terrier', 'scottie'],
  'Wheaten Terrier': ['wheaten terrier', 'soft coated wheaten terrier'],
  'Airedale Terrier': ['airedale terrier', 'airedale'],
  'Tibetan Terrier': ['tibetan terrier'],
  Terrier: ['terrier'],
  // Hounds.
  Beagle: ['beagle', 'beagel'],
  Hound: [
    'hound',
    'coonhound',
    'bloodhound',
    'foxhound',
    'plott hound',
    'plott',
    'treeing walker coonhound',
    'bluetick coonhound',
    'redbone coonhound',
    'harrier',
    'beagle',
  ],
  'Basset Hound': ['basset hound', 'basset'],
  Greyhound: ['greyhound', 'whippet'],
  'Rhodesian Ridgeback': ['rhodesian ridgeback', 'ridgeback'],
  // Gun dogs.
  'Cocker Spaniel': ['cocker spaniel', 'cocker'],
  'Springer Spaniel': ['springer spaniel', 'english springer spaniel', 'springer'],
  Brittany: ['brittany', 'brittany spaniel'],
  Pointer: ['pointer', 'german shorthaired pointer', 'german wirehaired pointer', 'english pointer', 'gsp'],
  Vizsla: ['vizsla'],
  Weimaraner: ['weimaraner', 'weimeraner', 'weim'],
  Setter: ['setter', 'irish setter', 'english setter', 'gordon setter'],
  Dalmatian: ['dalmatian', 'dalmation'],
  // Big mountain and guardian dogs.
  'Great Pyrenees': ['great pyrenees', 'great pyranees', 'pyrenees', 'pyr'],
  'Bernese Mountain Dog': ['bernese mountain dog', 'bernese', 'berner', 'mountain dog'],
  'Saint Bernard': ['saint bernard', 'st bernard'],
  Newfoundland: ['newfoundland', 'newfie'],
  'Anatolian Shepherd': ['anatolian shepherd', 'anatolian', 'kangal'],
  // Others a Midwest shelter lists.
  'Shar-Pei': ['shar pei', 'sharpei', 'chinese shar pei', 'chinese sharpei'],
  Catahoula: ['catahoula', 'catahoula leopard dog'],
  Cur: ['cur', 'black mouth cur', 'mountain cur'],
  Basenji: ['basenji'],
}

/** Words that name two families at once (a cross), or a family loosely. */
const CROSS_WORDS: Record<string, readonly string[]> = {
  retriever: ['Labrador', 'Golden Retriever'],
  spaniel: ['Cocker Spaniel', 'Springer Spaniel', 'Brittany'],
  doodle: ['Poodle', 'Golden Retriever', 'Labrador'],
  goldendoodle: ['Poodle', 'Golden Retriever'],
  labradoodle: ['Poodle', 'Labrador'],
  'lab doodle': ['Poodle', 'Labrador'],
  aussiedoodle: ['Australian Shepherd', 'Poodle'],
  bernedoodle: ['Bernese Mountain Dog', 'Poodle'],
  sheepadoodle: ['Old English Sheepdog', 'Poodle'],
  schnoodle: ['Schnauzer', 'Poodle'],
  maltipoo: ['Maltese', 'Poodle'],
  cockapoo: ['Cocker Spaniel', 'Poodle'],
  cavapoo: ['Cavalier', 'Poodle'],
  yorkipoo: ['Yorkie', 'Poodle'],
  shihpoo: ['Shih Tzu', 'Poodle'],
  morkie: ['Maltese', 'Yorkie'],
  shorkie: ['Shih Tzu', 'Yorkie'],
  chorkie: ['Chihuahua', 'Yorkie'],
  chiweenie: ['Chihuahua', 'Dachshund'],
  pomchi: ['Pomeranian', 'Chihuahua'],
  puggle: ['Pug', 'Beagle'],
  pomsky: ['Pomeranian', 'Husky'],
  pitsky: ['Pit Bull', 'Husky'],
  shepsky: ['German Shepherd', 'Husky'],
  sheprador: ['German Shepherd', 'Labrador'],
  labrabull: ['Labrador', 'Pit Bull'],
  borador: ['Border Collie', 'Labrador'],
}

/**
 * Families that are easily taken for one another, above all in a mix. A shelter names a stray's
 * breed by looking at it, and so does an owner whose dog came without papers, so two posts about
 * one dog often name different breeds from the same group. A family may sit in several groups.
 */
const LOOKALIKES: readonly (readonly string[])[] = [
  ['Labrador', 'Golden Retriever', 'Flat-Coated Retriever', 'Chesapeake Bay Retriever'],
  ['German Shepherd', 'Belgian Malinois', 'Dutch Shepherd'],
  ['Australian Shepherd', 'Border Collie', 'Collie', 'Shetland Sheepdog', 'Australian Cattle Dog', 'English Shepherd'],
  ['Husky', 'Akita', 'Shiba Inu', 'Samoyed', 'American Eskimo', 'Elkhound'],
  ['American Eskimo', 'Pomeranian', 'Samoyed'],
  ['Pit Bull', 'American Bulldog', 'Bull Terrier', 'Boxer', 'Bulldog', 'Dogo Argentino'],
  ['Mastiff', 'Cane Corso', 'Presa Canario', 'Dogo Argentino', 'Great Dane', 'American Bulldog'],
  ['Rottweiler', 'Doberman'],
  ['Bulldog', 'French Bulldog', 'Boston Terrier', 'Pug'],
  ['Chihuahua', 'Miniature Pinscher', 'Rat Terrier', 'Italian Greyhound'],
  ['Maltese', 'Bichon', 'Havanese', 'Shih Tzu', 'Lhasa Apso', 'Poodle', 'Pekingese', 'Tibetan Terrier'],
  [
    'Yorkie',
    'Jack Russell',
    'Rat Terrier',
    'Fox Terrier',
    'Schnauzer',
    'Westie',
    'Cairn Terrier',
    'Scottish Terrier',
    'Wheaten Terrier',
    'Airedale Terrier',
    'Terrier',
  ],
  // A shelter's bare "terrier" is often a pit-type dog: a little evidence, never a contradiction.
  ['Terrier', 'Pit Bull', 'Bull Terrier', 'Boston Terrier'],
  ['Beagle', 'Hound', 'Basset Hound'],
  ['Cocker Spaniel', 'Springer Spaniel', 'Brittany', 'Cavalier', 'Setter'],
  ['Pointer', 'Vizsla', 'Weimaraner'],
  ['Great Pyrenees', 'Bernese Mountain Dog', 'Saint Bernard', 'Newfoundland', 'Anatolian Shepherd'],
  ['Catahoula', 'Cur', 'Australian Cattle Dog'],
]

/** Words that say a mix on their own, wherever they stand. */
const MIX_WORDS = new Set(['mix', 'mixed', 'cross', 'crossbreed', 'x', 'blend', 'mutt'])

/** The longest phrase the tables hold, in words. */
const MAX_PHRASE = 4

/** A word as the tables key it: lower case, letters only, a hyphen read as a space. */
const key = (word: string) =>
  word
    .toLowerCase()
    .replace(/[^a-z\s/&+,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const BREED_LOOKUP = new Map<string, string[]>()
for (const [family, words] of Object.entries(BREED_FAMILIES)) {
  for (const w of words) BREED_LOOKUP.set(key(w), [...(BREED_LOOKUP.get(key(w)) ?? []), family])
}
for (const [w, families] of Object.entries(CROSS_WORDS)) BREED_LOOKUP.set(key(w), [...families])

const ALIKE = new Map<string, Set<string>>()
for (const group of LOOKALIKES) {
  for (const family of group) {
    const others = ALIKE.get(family) ?? new Set<string>()
    for (const other of group) if (other !== family) others.add(other)
    ALIKE.set(family, others)
  }
}

export type BreedRead = { families: Set<string>; mix: boolean }

/**
 * The families one part of a breed word names: the whole part when the tables hold it, or else
 * every phrase of it they hold, longest first ("lab pit" names two, "brindle shepherd" names
 * one, "german shepherd dog" names the shepherd and not the word "dog").
 */
function familiesOf(part: string): { families: string[]; phrases: number } {
  const whole = BREED_LOOKUP.get(part)
  if (whole !== undefined) return { families: whole, phrases: 1 }
  const tokens = part.split(' ').filter(Boolean)
  const families: string[] = []
  let phrases = 0
  for (let at = 0; at < tokens.length; ) {
    let took = 0
    for (let n = Math.min(MAX_PHRASE, tokens.length - at); n >= 1 && took === 0; n--) {
      const found = BREED_LOOKUP.get(tokens.slice(at, at + n).join(' '))
      if (found !== undefined) {
        families.push(...found)
        phrases++
        took = n
      }
    }
    at += took === 0 ? 1 : took
  }
  return { families, phrases }
}

/** The most words a breed phrase the tables hold runs to. */
export const MAX_BREED_PHRASE = MAX_PHRASE

/** Whether the tables hold this phrase (lower case, words joined by one space) as a breed or a cross. */
export function isBreedPhrase(phrase: string): boolean {
  return BREED_LOOKUP.has(key(phrase))
}

/** The breed families a post's breed words name, and whether it says mix. Unknown words add nothing. */
export function readBreeds(words: readonly string[]): BreedRead {
  const families = new Set<string>()
  let mix = false
  for (const raw of words) {
    // "lab/husky", "lab and shepherd", "lab x husky", "maltese and poodle - miniature": each part
    // is looked up on its own.
    const parts = key(raw)
      .split(/\s*(?:\/|&|\+|,| and )\s*/)
      .filter(Boolean)
    if (parts.length > 1) mix = true
    for (const part of parts) {
      const tokens = part.split(' ')
      const plain = tokens.filter((t) => !MIX_WORDS.has(t)).join(' ')
      if (plain !== part) mix = true
      if (plain === '' || plain === 'breed') continue
      const read = familiesOf(plain)
      for (const f of read.families) families.add(f)
      // Two breeds named in one part ("collie husky") are a mix too.
      if (read.phrases > 1) mix = true
    }
  }
  return { families, mix }
}

/**
 * A family of `theirs` and a family of `mine` that are easily taken for one another, or null when
 * no two are. Only asked when the two reads share no family.
 */
export function lookalikeOf(
  theirs: ReadonlySet<string>,
  mine: ReadonlySet<string>,
): { theirs: string; mine: string } | null {
  for (const t of theirs) {
    const others = ALIKE.get(t)
    if (others === undefined) continue
    for (const m of mine) if (others.has(m)) return { theirs: t, mine: m }
  }
  return null
}

/** Each colour family with the words posts use for it. The first word is how a reason names it. */
const COLOR_FAMILIES: Record<string, readonly string[]> = {
  yellow: [
    'yellow',
    'tan',
    'fawn',
    'red',
    'gold',
    'golden',
    'blonde',
    'blond',
    'buff',
    'apricot',
    'wheaten',
    'sable',
    'orange',
    'caramel',
    'honey',
    'light brown',
  ],
  black: ['black', 'dark', 'jet black', 'ebony'],
  brown: ['brown', 'chocolate', 'liver', 'dark brown', 'mocha', 'chestnut', 'dark', 'light brown'],
  'black and tan': [
    'black and tan',
    'black tan',
    'black & tan',
    'tricolor',
    'tri color',
    'tri-color',
    'tri',
    'tricolour',
  ],
  white: ['white', 'cream', 'off white', 'off-white', 'ivory'],
  grey: ['grey', 'gray', 'silver', 'blue', 'slate', 'charcoal'],
  brindle: ['brindle', 'striped', 'tiger', 'tiger striped'],
  merle: ['merle', 'blue merle', 'red merle', 'dapple'],
  spotted: ['spotted', 'spots', 'speckled', 'ticked', 'roan', 'dalmatian'],
}

const COLOR_LOOKUP = new Map<string, string[]>()
for (const [family, words] of Object.entries(COLOR_FAMILIES)) {
  for (const w of words) COLOR_LOOKUP.set(w, [...(COLOR_LOOKUP.get(w) ?? []), family])
}

/** Whether the tables hold this phrase (lower case, words joined by one space) as a colour. */
export function isColorPhrase(phrase: string): boolean {
  return COLOR_LOOKUP.has(phrase)
}

const cleanColor = (word: string) =>
  word
    .toLowerCase()
    .replace(/[^a-z\s/&+,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** The colour words a post's words name, each as the tables hold it: a whole phrase, or its parts. */
function colorWordsOf(words: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of words) {
    const word = cleanColor(raw.replace(/&/g, ' and '))
    if (COLOR_LOOKUP.has(word)) {
      out.push(word)
      continue
    }
    for (const part of word.split(/\s*(?:\/|,| and | with )\s*|\s+/)) if (COLOR_LOOKUP.has(part)) out.push(part)
  }
  return out
}

/** The colour families a post's colour words name. "black and white" names black and white. */
export function readColors(words: readonly string[]): Set<string> {
  return new Set(colorWordsOf(words).flatMap((w) => COLOR_LOOKUP.get(w) ?? []))
}

/**
 * Colour words that light or a photo can swap (#110): one coat said two ways by two people. A pair
 * whose colours share no family, and whose shorter description is all answered by a swap, is not
 * counted against: it adds nothing and takes nothing away, so it never lifts a band (#77).
 *
 * Each group was measured on its own on 2026-12-16, on both synthetic sets and on a private copy of
 * real posts, and kept only if it grew the likely pairs by a tenth at most and hurt no recall:
 * - fawn, tan or red with grey, silver or blue: kept. The synthetic sets moved by 0.01 likely pairs
 *   per lost post and not at all in recall or rank, since their posts never say a coat across a
 *   swap. With a quarter of the grey coats said fawn or tan, it took recall at 5 from 91.4% to
 *   92.8% (94.2% to 95.7% without the shelter lists). On the real copy it touched 10 kept pairs and
 *   grew them by 0.9%.
 * - chocolate or liver with black: dropped. It moved nothing on any of the three, and an owner who
 *   says chocolate means it against black, the commonest coat.
 * - cream with white: nothing to add. Cream is a word of the white family, so the two agree in full.
 * - lilac: no post on the real copy said it, and the tables don't read it, so it is left out.
 */
const LIGHT_SWAPS: readonly { a: readonly string[]; b: readonly string[] }[] = [
  // A dilute coat reads warm under warm light and grey under white light, and a photo's white
  // balance swaps them too.
  { a: ['fawn', 'tan', 'red'], b: ['grey', 'gray', 'silver', 'blue'] },
]

const swapsOf = (word: string): readonly string[] =>
  LIGHT_SWAPS.flatMap((g) => (g.a.includes(word) ? g.b : g.b.includes(word) ? g.a : []))

/**
 * A colour word of `theirs` and one of `mine` that light can swap, when every colour word of the
 * shorter description has such a partner on the other side; null otherwise. Only asked when the two
 * share no colour family.
 */
export function lightSwapOf(
  theirs: readonly string[],
  mine: readonly string[],
): { theirs: string; mine: string } | null {
  const t = colorWordsOf(theirs)
  const m = colorWordsOf(mine)
  if (t.length === 0 || m.length === 0) return null
  const [short, long] = readColors(t).size <= readColors(m).size ? [t, m] : [m, t]
  if (!short.every((w) => swapsOf(w).some((p) => long.includes(p)))) return null
  for (const w of t) {
    const partner = m.find((p) => swapsOf(w).includes(p))
    if (partner !== undefined) return { theirs: w, mine: partner }
  }
  return null
}
