import { describe, expect, it } from 'vitest'
import type { Listing } from '../listing.ts'
import { findTown } from '../towns.ts'
import { POUNDS, poundOf } from './pounds.ts'
import { settlingCheck, writePairMessages } from './write.ts'

// Made-up posts on reserved example domains, with made-up names and 555-01xx numbers in their
// contact lines. A pound's stray uses its list's real address shape with a made-up animal number.

const afton = findTown('Afton') ?? { lat: 0, lon: 0 }
const [macc, saintPaul] = POUNDS as [(typeof POUNDS)[number], (typeof POUNDS)[number]]

function post(over: Partial<Listing> = {}): Listing {
  return {
    id: 2,
    sourceId: 'saved-posts',
    sourceKey: 'https://board.example/posts/f-2',
    url: 'https://board.example/posts/f-2',
    kind: 'found',
    species: 'dog',
    postedAt: '2026-03-08T18:00:00.000Z',
    placeText: 'Elm St and 3rd Ave',
    town: 'Afton',
    county: null,
    lat: afton.lat,
    lon: afton.lon,
    placePrecision: 'town',
    traits: { breeds: ['boxer', 'pit bull'], colors: ['tan', 'black'], size: 'medium', sex: 'male', age: 'young' },
    text: 'Found a friendly boxer by the creek.',
    photoUrls: ['https://board.example/f-2.jpg'],
    contact: 'Text Rowan Quill, 555-0177',
    firstSeenAt: '2026-03-08T19:00:00.000Z',
    lastSeenAt: '2026-03-08T19:00:00.000Z',
    goneAt: null,
    ...over,
  }
}

const lost = post({
  id: 1,
  sourceKey: 'https://board.example/posts/l-1',
  url: 'https://board.example/posts/l-1',
  kind: 'lost',
  postedAt: '2026-03-02T18:00:00.000Z',
  placeText: null,
  traits: { breeds: ['boxer'], colors: ['tan'], size: 'medium', sex: 'male', age: 'young' },
  text: 'Young tan boxer with a white chest. Answers to Biscuit.',
  photoUrls: ['https://board.example/l-1.jpg'],
  contact: 'Call Marlow Fenn at 555-0142 or marlow@example.com',
})

const stray = post({
  id: 3,
  sourceId: 'macc-strays',
  sourceKey: 'Z900123',
  url: 'https://24petconnect.com/MACCStrayPets/Details/MNPL/Z900123',
  kind: 'shelter-stray',
  placeText: '3400 block of Elm Ave N',
  traits: { breeds: ['boxer'], colors: ['tan'], size: 'medium', sex: 'male', age: 'young' },
  text: null,
  contact: null,
})

describe('writePairMessages', () => {
  it('writes a found dog’s two messages: who writes, the post with where and when, the doubt and one question', () => {
    const m = writePairMessages(lost, post(), [
      'Posted 6 days after the lost post',
      'Both have a docked or missing tail',
    ])
    expect(m.check).toBe('white')
    expect(m.family).toEqual({
      to: 'family',
      label: 'To the family',
      url: 'https://board.example/posts/l-1',
      linkWords: 'Open the lost post',
      text: "Hi, I'm a volunteer who compares lost and found posts. A young tan and black male boxer and pit bull mix with a docked or missing tail was found near Elm St and 3rd Ave on March 8, 6 days after your post: https://board.example/posts/f-2. I can't be sure from the photos, but it's worth a look. If you think it could be him, ask the finder whether he has any white on his chest or toes. I hope this helps you find him.",
    })
    expect(m.other).toEqual({
      to: 'finder',
      label: 'To the finder',
      url: 'https://board.example/posts/f-2',
      linkWords: 'Open the found post',
      text: "Hi, thank you for helping this dog. I'm a volunteer who compares lost and found posts. A young tan male boxer was reported lost near Afton on March 2: https://board.example/posts/l-1. I can't be sure from the photos, so could you tell me whether he has any white on his chest or toes?",
    })
  })

  it('writes a pound’s dog with its name, phone and animal number, asks the family to call soon, and asks no chip', () => {
    const m = writePairMessages(lost, stray, [])
    expect(m.family.text).toBe(
      `Hi, I'm a volunteer who compares lost and found posts. Minneapolis Animal Care and Control took in a young tan male boxer on March 8, found near 3400 block of Elm Ave N: https://24petconnect.com/MACCStrayPets/Details/MNPL/Z900123. I can't be sure from the photos, but I'd call soon, because stray holds are short: ${macc.phone}, animal number Z900123. When you call, ask whether he has any white on his chest or toes. I hope this helps you find him.`,
    )
    expect(m.other).toMatchObject({ to: 'pound', label: 'To Minneapolis Animal Care and Control' })
    expect(m.other.text).toBe(
      "Hi, I'm a volunteer who compares lost and found posts. Your animal Z900123 might be worth comparing with a young tan male boxer reported lost near Afton on March 2: https://board.example/posts/l-1. I can't be sure from the photos, so could you tell me whether he has any white on his chest or toes? Thank you for all you do.",
    )
    // A pound's card that gives a house number is written as its block: it may be someone's home.
    const housed = writePairMessages(lost, { ...stray, placeText: '3412 Elm Ave N' }, [])
    expect(housed.family.text).toContain('found near 3400 block of Elm Ave N:')
    expect(housed.family.text).not.toContain('3412')
  })

  it('writes a sighting in the past tense, to whoever posted it, with the lost dog’s pronouns', () => {
    const shy = post({
      ...lost,
      traits: { breeds: [], colors: ['brindle'], size: 'unknown', sex: 'female', age: 'unknown' },
      text: 'Shy brindle girl with one blue eye.',
    })
    const seen = post({
      kind: 'sighting',
      placeText: null,
      postedAt: '2026-03-04T18:00:00.000Z',
      traits: { breeds: [], colors: ['brindle'], size: 'large', sex: 'unknown', age: 'unknown' },
      text: 'Saw a big brindle dog with a white chest running along the trail.',
    })
    const m = writePairMessages(shy, seen, [])
    expect(m.check).toBe('eyes')
    expect(m.family.text).toBe(
      "Hi, I'm a volunteer who compares lost and found posts. Someone saw a large brindle dog near Afton on March 4, 2 days after your post: https://board.example/posts/f-2. I can't be sure from the photos, but it's worth a look. If you think it could be her, ask whoever posted it what colour her eyes were. I hope this helps you find her.",
    )
    expect(m.other).toMatchObject({ to: 'spotter', label: 'To whoever saw the dog', linkWords: 'Open the sighting' })
    expect(m.other.text).toBe(
      "Hi, thank you for posting what you saw. I'm a volunteer who compares lost and found posts. A brindle female dog was reported lost near Afton on March 2: https://board.example/posts/l-1. I can't be sure from the photos, so could you tell me what colour her eyes were?",
    )
  })

  it('gives a pound’s phone when a found post names the pound, and never a word of the post’s contact lines', () => {
    const named = post({ text: 'Found him near the park, he is at Saint Paul Animal Services now.' })
    const m = writePairMessages(lost, named, [])
    expect(m.family.text).toContain(
      `the post names Saint Paul Animal Care and Control (${saintPaul.phone}), and stray holds are short`,
    )
    // A place that shares a word with a contact line gives way to the town.
    const nearHome = writePairMessages(lost, post({ placeText: 'Quill Ct and Elm St' }), [])
    expect(nearHome.family.text).toContain('was found near Afton on March 8')
  })

  // Every template: each kind of listing, held by a pound or not, each question, with and without
  // photos, and dogs of every sex.
  const others: Listing[] = []
  for (const kind of ['found', 'shelter-stray', 'sighting', 'unknown'] as const)
    for (const text of [null, 'White chest and toes, blue eyes, microchipped.', 'He is at MACC now.'])
      for (const sex of ['male', 'female', 'unknown'] as const)
        for (const photoUrls of [[], ['https://board.example/x.jpg']])
          others.push(post({ kind, text, photoUrls, traits: { ...post().traits, sex } }), { ...stray, kind, text })
  const losts = (['male', 'female', 'unknown'] as const).map((sex) =>
    post({ ...lost, traits: { ...lost.traits, sex } }),
  )
  const all = losts.flatMap((l) =>
    others.flatMap((o) => {
      const m = writePairMessages(l, o, ['Both are missing a leg'])
      return [m.family.text, m.other.text]
    }),
  )
  const SAME =
    /\bsame dog\b|\b(?:is|it's|it is|that's) (?:your|their|the same) dog\b|\bit'?s (?:him|her)\b|\bthis is (?:him|her)\b|\bfound your dog\b|\bmatch|\bdefinitely\b|\bidentif/i

  it('never says the two are the same dog, in any template', () => {
    expect(all.length).toBeGreaterThan(400)
    for (const text of all) expect(text).not.toMatch(SAME)
  })

  it('keeps every message to five sentences that say who writes and that the photos can’t settle it', () => {
    for (const text of all) {
      expect((text.match(/[.?!](?=\s|$)/g) ?? []).length).toBeLessThanOrEqual(5)
      expect(text).toContain("I'm a volunteer who compares lost and found posts.")
      expect(text).toMatch(/I can't be sure from the (?:photos|posts)/)
      // No name and no contact detail: not the dog's name from the post's words, not the posters'.
      expect(text).not.toMatch(/biscuit|marlow|fenn|rowan|quill|555-01|example\.com/i)
    }
  })
})

describe('settlingCheck', () => {
  const found = (text: string | null) => post({ text })
  const lostSaying = (text: string) => post({ ...lost, text })

  it('asks first what the lost post names and the other leaves out, then what neither names', () => {
    expect(settlingCheck(lostSaying('White chest.'), found(null))).toBe('white')
    expect(settlingCheck(lostSaying('White toes, chipped.'), found('White paws.'))).toBe('chip')
    expect(settlingCheck(lostSaying('A sweet dog.'), found(null))).toBe('white')
    expect(settlingCheck(lostSaying('White chest.'), found('White chest, brown eyes, scanned for a chip.'))).toBe(
      'face',
    )
  })

  it('never asks a pound about a chip, and "keep an eye out" is not about the eyes', () => {
    expect(settlingCheck(lostSaying('Microchipped.'), stray)).toBe('white')
    expect(settlingCheck(lostSaying('Please keep an eye out. Microchipped.'), found('White chest.'))).toBe('chip')
  })
})

describe('poundOf', () => {
  it('knows a pound’s stray by its page or its list, and a pound a found post names', () => {
    expect(poundOf(stray)).toMatchObject({ pound: { name: macc.name }, number: 'Z900123', how: 'holds' })
    expect(poundOf({ ...stray, url: 'https://24petconnect.com/MACCStrayPets?at=DOG' })).toMatchObject({
      number: 'Z900123',
      how: 'holds',
    })
    expect(poundOf(post({ text: 'Taken to St. Paul Animal Control.' }))).toMatchObject({
      pound: { name: saintPaul.name },
      number: null,
      how: 'named',
    })
  })

  it('knows no pound in another town’s name, or in a lost post’s words', () => {
    expect(poundOf(post({ text: 'South St. Paul animal control has him.' }))).toBeNull()
    expect(poundOf(post({ kind: 'lost', text: 'We called Saint Paul Animal Care and Control.' }))).toBeNull()
  })
})
