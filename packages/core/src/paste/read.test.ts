import { describe, expect, it } from 'vitest'
import { ageOfField, blockOfPlace, minnesotaDay, readPost, sexOfField, sizeOfField } from './read.ts'

// Made-up posts in the shapes people write. No real dog, person, post or phone number: the towns
// are public names from the towns table, and the number is one of the reserved 555-01xx ones.

// A Wednesday afternoon in Minnesota.
const NOW = '2026-12-16T20:00:00.000Z'

describe('readPost', () => {
  it('reads a lost post', () => {
    const r = readPost(
      'LOST DOG in Blaine, MN. Black lab mix, neutered male, about 70 lbs, 5 years old. Ran off Sunday night. Wearing a red collar.',
      NOW,
    )
    expect(r).toMatchObject({
      kind: 'lost',
      species: 'dog',
      traits: { breeds: ['lab mix'], colors: ['black'], size: 'large', sex: 'male', age: 'adult' },
      town: 'Blaine',
      day: '2026-12-13',
    })
    // What each field was read from, for the screen. The collar's colour is not the dog's.
    expect(r.from).toMatchObject({ town: 'Blaine', breeds: 'lab', colors: 'Black', size: '70 lbs', day: 'Sunday' })
  })

  it('reads a found post', () => {
    const r = readPost(
      'Found this sweet girl wandering near Coon Rapids on 12/14. Spayed female, small brindle and white terrier, maybe 2 yrs old.',
      NOW,
    )
    expect(r).toMatchObject({
      kind: 'found',
      traits: { breeds: ['terrier'], colors: ['brindle', 'white'], size: 'small', sex: 'female', age: 'young' },
      town: 'Coon Rapids',
      day: '2026-12-14',
    })
  })

  it('reads a sighting, and leaves every field it names nothing for unknown', () => {
    const r = readPost('Spotted a medium tan dog running loose in Minneapolis yesterday. Could not catch it.', NOW)
    expect(r).toMatchObject({
      kind: 'sighting',
      species: 'dog',
      traits: { breeds: [], colors: ['tan'], size: 'medium', sex: 'unknown', age: 'unknown' },
      town: 'Minneapolis',
      day: '2026-12-15',
    })
    expect(r.from.sex).toBeUndefined()
  })

  it('gives nothing for a post with no usable words', () => {
    expect(readPost('Please share! Thank you all.', NOW)).toEqual({
      kind: 'unknown',
      species: 'unknown',
      traits: { breeds: [], colors: [], size: 'unknown', sex: 'unknown', age: 'unknown' },
      town: null,
      day: null,
      place: null,
      zip: null,
      marks: null,
      from: {},
      unsure: {},
    })
  })

  it('never guesses: lost and found both, two towns, two sexes, a day still to come', () => {
    const r = readPost('Lost or found? A male or female dog seen in Blaine or in Anoka. Held until 12/20.', NOW)
    expect(r.kind).toBe('unknown')
    expect(r.unsure.kind).toBe('Lost, found'.toLowerCase())
    expect(r.town).toBeNull()
    expect(r.unsure.town).toBe('Blaine, Anoka')
    expect(r.traits.sex).toBe('unknown')
    expect(r.day).toBeNull()
    // "If found, please call" and "last seen" say nothing about the kind.
    expect(readPost('Lost dog, last seen near the river. If found please call.', NOW).kind).toBe('lost')
  })

  it('copies no name, phone number or address into a trait', () => {
    const r = readPost(
      'Found a dog. Call Jordan Zorbulon at 612-555-0123 or 555-0142, 4012 Example Ave, Jasper is his name. Last seen at Lowry and Penn.',
      NOW,
    )
    const traits = JSON.stringify([r.traits, r.town, r.day])
    for (const word of ['jordan', 'zorbulon', '555', '0123', '0142', '4012', 'example', 'jasper', 'lowry']) {
      expect(traits.toLowerCase()).not.toContain(word)
    }
    expect(r.town).toBeNull()
    expect(r.day).toBeNull()
  })
})

describe('the place, the postal code and the marks (#108)', () => {
  const read = (words: string) => readPost(words, NOW)

  it('reads cross streets, a block and a postal code the codes table holds', () => {
    expect(read('Lost near Elm St & 3rd Ave, Minneapolis MN 55408. Black lab.')).toMatchObject({
      place: 'Elm St and 3rd Ave',
      zip: '55408',
    })
    expect(read('Found on the 3400 block of Oak Ave N this morning.').place).toBe('3400 block of Oak Ave N')
    expect(read('Last seen at Cedar and Pine, heading west.').place).toBe('Cedar and Pine')
    expect(read('Spotted near Willow Creek Park.').place).toBe('Willow Creek Park')
    // A number the table doesn't hold, or an id, is no postal code.
    expect(read('Lost near 90210. Kennel ID 55408.').zip).toBeNull()
  })

  it('gives a house number as its block, never the number', () => {
    const r = read('Found at 3412 Oak Ave N, very friendly.')
    expect(r.place).toBe('3400 block of Oak Ave N')
    expect(JSON.stringify(r)).not.toContain('3412')
    expect(read('Found at 12 Oak Ave.').place).toBe('Oak Ave')
    // The same rule over a place someone typed, or a pound's list gave.
    expect(blockOfPlace('3412 Oak Ave N, Minneapolis 55409')).toBe('3400 block of Oak Ave N, Minneapolis 55409')
    expect(blockOfPlace('near 12 Oak Ave')).toBe('near Oak Ave')
    expect(blockOfPlace('3400 block of Oak Ave N')).toBe('3400 block of Oak Ave N')
    expect(blockOfPlace('Kennel #3412, Elm St and Oak Ave')).toBe('Kennel #3412, Elm St and Oak Ave')
  })

  it('reads the marks as written, with no name, phone number or address after call', () => {
    const r = read(
      'Black lab, white chest, red collar. Call Jordan Zorbulon at 612-555-0123. Answers to Zibble. Tag says Biscuit. Found at 4012 Example Ave.',
    )
    expect(r.marks).toBe('white chest, red collar.')
    // A number of seven digits or more is a phone, a chip or an id, with separators or none.
    expect(read('Red collar, tag 6125550123, white chest.').marks).toBe('Red collar, white chest.')
    expect(read('Blue collar, chip 985 112 004 5, white toes.').marks).toBe('Blue collar, white toes.')
    expect(read('Has a docked tail and one blue eye. She slipped her collar.').marks).toBe(
      'Has a docked tail and one blue eye.',
    )
  })

  it('leaves the place empty when it is unclear', () => {
    const two = read('Lost near Elm St, then seen on Oak Ave.')
    expect(two.place).toBeNull()
    expect(two.unsure.place).toBe('Elm St; Oak Ave')
    // Two people, two towns, colours: no corner.
    expect(read('Found by Sam and Alex near the dog park.').place).toBeNull()
    expect(read('Lost near Blaine and Anoka.').place).toBeNull()
    expect(read('Lost at Black and Tan.').place).toBeNull()
    expect(read('Lost near 55408, found near 55412.').zip).toBeNull()
  })

  it('reads a postal code from the place only, never from a vet or a pound named after it (ADR-0013)', () => {
    expect(read('Found near Elm St and Oak Ave. Bring him to Example Vet, Minneapolis 55409.')).toMatchObject({
      place: 'Elm St and Oak Ave',
      zip: null,
    })
    expect(read('Found near Elm St and Oak Ave, bring him to Example Vet, Minneapolis 55409.').zip).toBeNull()
    expect(read('Found a beagle. Bring him to Example Vet, Minneapolis 55409.').zip).toBeNull()
    expect(read('Zorbel St, St. Paul, MN 55410\nFriendly beagle.').zip).toBe('55410')
  })
})

describe('how long a dog has been gone', () => {
  it('is never read as its age', () => {
    const age = (words: string) => readPost(words, NOW).traits.age
    expect(age('Lost 3 weeks ago, black lab male')).toBe('unknown')
    expect(age('Black lab male, missing for 2 months now')).toBe('unknown')
    expect(age('Black lab, 4 months old, lost 3 weeks ago')).toBe('puppy')
    expect(age('Black lab male, about 5 months')).toBe('puppy')
  })
})

describe('the fields a saver gives on their own', () => {
  it('reads sex, size and age words, and leaves anything else unknown', () => {
    expect([sexOfField('Neutered Male'), sexOfField('F'), sexOfField('unknown')]).toEqual(['male', 'female', 'unknown'])
    expect([sizeOfField('XL'), sizeOfField('45 lbs'), sizeOfField('small/medium')]).toEqual([
      'large',
      'medium',
      'unknown',
    ])
    expect([ageOfField('8 weeks'), ageOfField('young adult'), ageOfField('10 years'), ageOfField('?')]).toEqual([
      'puppy',
      'young',
      'senior',
      'unknown',
    ])
  })

  it("counts a day on Minnesota's calendar", () => {
    expect(minnesotaDay('2026-12-17T03:00:00.000Z')).toBe('2026-12-16')
  })
})
