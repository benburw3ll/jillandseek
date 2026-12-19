import { describe, expect, it } from 'vitest'
import { listingOfPost, postKey, SAVED_POSTS_SOURCE, SavedPostInput, traitsInSavedWords } from './post.ts'

// Made-up posts with links on example domains.

const NOW = '2026-12-16T20:00:00.000Z'
const made = (body: unknown) => listingOfPost(SavedPostInput.parse(body), NOW)

describe('a saved post as a listing', () => {
  it('keys a post by its link, without a fragment or tracking, and by the saver key when given', () => {
    expect(postKey('https://Board.Example.org/p/1?utm_source=x&id=4#photo')).toBe('https://board.example.org/p/1?id=4')
    expect(postKey('https://board.example.org/p/1', 'b')).toBe('https://board.example.org/p/1#b')
    expect(postKey(`https://board.example.org/${'x'.repeat(200)}`)).toBeNull()
  })

  it('reads a field left out from the words, and never reads over one the saver gave', () => {
    const words = 'Found a black lab mix in Blaine yesterday, neutered male.'
    expect(made({ link: 'https://board.example.org/p/2', extra: words })?.candidate).toMatchObject({
      sourceId: SAVED_POSTS_SOURCE,
      kind: 'found',
      species: 'dog',
      town: 'Blaine',
      postedAt: '2026-12-15T12:00:00.000Z',
      traits: { breeds: ['lab mix'], colors: ['black'], sex: 'male' },
      text: words,
      contact: null,
    })
    // The saver cleared the breed and said the sex is not known: both stay so.
    const corrected = made({ link: 'https://board.example.org/p/2', extra: words, breed: '', sex: 'unknown' })
    expect(corrected?.candidate.traits).toMatchObject({ breeds: [], colors: ['black'], sex: 'unknown' })
  })

  it('reads a place and postal code left out from the words, only where the words are sure (#108)', () => {
    const words = 'Found a tan terrier near Zorbel Ave and Quindle St, 55418.'
    expect(made({ link: 'https://board.example.org/p/4', extra: words })?.candidate.placeText).toBe(
      'Zorbel Ave and Quindle St 55418',
    )
    // What the saver gave is kept, and a code the place already holds is not said twice.
    const given = made({ link: 'https://board.example.org/p/4', extra: words, place: 'by the park, 55418' })
    expect(given?.candidate.placeText).toBe('by the park, 55418')
    // A place given holds its own code: one the words give with another place is not added to it.
    const elsewhere = made({ link: 'https://board.example.org/p/4', extra: words, place: 'by the park' })
    expect(elsewhere?.candidate.placeText).toBe('by the park')
    // A house number typed in the place is kept as its block.
    const house = made({ link: 'https://board.example.org/p/6', place: '3412 Zorbel Ave N' })
    expect(house?.candidate.placeText).toBe('3400 block of Zorbel Ave N')
    // Two places, or two codes, are not sure: neither is filled.
    const two = 'Seen on Zorbel Ave, then on Quindle St. Maybe 55418 or 55419.'
    expect(made({ link: 'https://board.example.org/p/5', extra: two })?.candidate.placeText).toBeNull()
  })

  it('keeps a colour field’s colours and drops a collar’s, and marks a reunited post', () => {
    const p = made({
      link: 'https://board.example.org/p/3',
      color: 'Black with white chest, red collar',
      status: 'reunited',
    })
    expect(p?.candidate.traits?.colors).toEqual(['black', 'white'])
    expect(p?.reunited).toBe(true)
  })

  it('reads the breed and the colour back from the words a post noted under its labels (#31)', () => {
    const p = made({
      link: 'https://board.example.org/p/7',
      extra: 'Brought in on Monday.',
      breed: 'Beagle mix',
      color: 'Black with white chest, red collar',
      marks: 'notch in the left ear',
    })
    const words = p?.candidate.text ?? ''
    expect(traitsInSavedWords(words, NOW)).toEqual({ breeds: ['beagle mix'], colors: ['black', 'white'] })
    // A later save's line comes after an earlier one's, and counts.
    expect(traitsInSavedWords(`${words}\nColour: tan`, NOW).colors).toEqual(['tan'])
    // Words that name neither under a label give neither: nothing is guessed from the rest.
    expect(traitsInSavedWords('A black dog.\nMarks: notch in the left ear', NOW)).toEqual({ breeds: [], colors: [] })
  })
})
