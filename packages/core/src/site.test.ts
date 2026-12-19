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

  it("names the same dog from the page the site's search opens and from its shelter's own page (#31)", () => {
    const key = '24petconnect.com/XMPL/A000001'
    // The search's page of a dog is the dog its shelter's stray list shows.
    expect(dogKeyOf('https://24petconnect.com/DetailsMain/XMPL/A000001')).toBe(key)
    expect(dogKeyOf('https://www.24petconnect.com/detailsmain/xmpl/a000001/?x=1')).toBe(key)
    expect(dogKeyOf('https://24petconnect.com/XmplStrayPets/Details/XMPL/A000001')).toBe(key)
    // A shelter with no list of its own name: its page is named by its code, and so is its dog's.
    const held = '24petconnect.com/PP0000/90000001'
    expect(dogKeyOf('https://24petconnect.com/PP0000/Details/PP0000/90000001')).toBe(held)
    expect(dogKeyOf('https://24petconnect.com/DetailsMain/PP0000/90000001')).toBe(held)
    expect(dogKeyOf('https://24petconnect.com/pp0000/Details/PP0000/90000001#photo')).toBe(held)
    expect(dogKeyOf('https://24petconnect.com/DetailsMain/PP0000/90000002')).not.toBe(held)
  })

  it("never names a dog from the public's reports, or from a page that only looks like one", () => {
    // The public's reports carry one code for everyone, and a number that is the report's.
    expect(dogKeyOf('https://24petconnect.com/DetailsMain/Public/9100001')).toBeNull()
    expect(dogKeyOf('https://24petconnect.com/XmplStrayPets/Details/public/9100001')).toBeNull()
    expect(dogKeyOf('https://24petconnect.com/Public/Details/Public/9100001')).toBeNull()
    // A list that is neither a shelter's strays, its adoptable dogs nor its own page.
    expect(dogKeyOf('https://24petconnect.com/PP0001/Details/PP0000/90000001')).toBeNull()
    // Not a dog's page: no number, more after it, or the shape on another site.
    expect(dogKeyOf('https://24petconnect.com/DetailsMain/PP0000')).toBeNull()
    expect(dogKeyOf('https://24petconnect.com/DetailsMain/PP0000/90000001/more')).toBeNull()
    expect(dogKeyOf('https://24petconnect.com/x/DetailsMain/PP0000/90000001')).toBeNull()
    expect(dogKeyOf('https://board.example.org/DetailsMain/PP0000/90000001')).toBeNull()
  })
})
