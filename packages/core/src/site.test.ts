import { describe, expect, it } from 'vitest'
import { dogKeyOf, onTwoSites, siteOf } from './site.ts'

// Made-up links on the reserved example domains.

describe('siteOf', () => {
  it('reads a link’s host without www, a port or a sign-in part, and nothing from words', () => {
    expect(siteOf('https://WWW.Board.Example.org/lost/1?x=2#top')).toBe('board.example.org')
    expect(siteOf('http://finds.example.net:8080')).toBe('finds.example.net')
    expect(siteOf('https://someone@shelter.example.com/a')).toBe('shelter.example.com')
    expect(siteOf('board.example.org/lost/1')).toBeNull()
    expect(siteOf('ftp://files.example.com/x')).toBeNull()
    expect(siteOf('https:///nothing')).toBeNull()
    expect(onTwoSites('https://www.board.example.org/a', 'https://board.example.org/b')).toBe(false)
    expect(onTwoSites('https://board.example.org/a', 'https://finds.example.net/b')).toBe(true)
    expect(onTwoSites('not a link', 'https://finds.example.net/b')).toBe(false)
  })
})

describe('dogKeyOf', () => {
  // A made-up shelter code and animal number, on the platform whose pages name a dog this way.
  it('names one dog on 24PetConnect whichever list its link goes through, and leaves any other link alone', () => {
    const key = '24petconnect.com/XMPL/A000001'
    expect(dogKeyOf('https://24petconnect.com/XmplStrayPets/Details/XMPL/A000001')).toBe(key)
    expect(dogKeyOf('https://www.24petconnect.com/XmplAdoptablePets/Details/xmpl/a000001/?at=DOG#top')).toBe(key)
    expect(dogKeyOf('https://24petconnect.com/XmplStrayPets/Details/XMPL/A000002')).not.toBe(key)
    // A report's number is not an animal's: a lost report never joins a found one, or a stray.
    expect(dogKeyOf('https://24petconnect.com/XmplLostPets/Details/XMPL/A000001')).toBeNull()
    expect(dogKeyOf('https://24petconnect.com/XmplFoundPets/Details/XMPL/A000001')).toBeNull()
    // A list's own page, another site's page of the same shape and words are not a dog's page.
    expect(dogKeyOf('https://24petconnect.com/XmplStrayPets?at=DOG')).toBeNull()
    expect(dogKeyOf('https://board.example.org/XmplStrayPets/Details/XMPL/A000001')).toBeNull()
    expect(dogKeyOf('24petconnect.com/XmplStrayPets/Details/XMPL/A000001')).toBeNull()
  })
})
