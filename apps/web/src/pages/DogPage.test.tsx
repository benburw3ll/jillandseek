import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi, listing, renderAt, source } from '../test/render.tsx'

// A made-up dog and synthetic listings. Nothing here is a real dog, post or place.

const RAN = '2026-01-10T12:30:00.000Z'

const dog = {
  id: 7,
  label: 'Zorbulon',
  lastSeenAt: '2026-01-08T12:00:00.000Z',
  lastSeenTown: 'Quuxville',
  lastSeenPlace: null,
  lat: null,
  lon: null,
  placePrecision: 'unknown',
  traits: { breeds: ['zorbulon hound'], colors: ['teal'], size: 'small', sex: 'female', age: 'adult' },
  marks: null,
  notes: null,
  photos: [],
  status: 'missing',
  foundAt: null,
  createdAt: '2026-01-08T13:00:00.000Z',
  updatedAt: '2026-01-08T13:00:00.000Z',
}

const match = (listingId: number, extra: Record<string, unknown> = {}) => ({
  dogId: 7,
  listingId,
  score: 0.8765,
  band: 'strong',
  reasons: [`Reason for listing ${listingId}`],
  setAsideReason: null,
  computedAt: RAN,
  ...extra,
})

const items = [
  {
    match: match(2, { reasons: ['Found 3 km from where she was last seen', 'Breed: zorbulon hound, the same'] }),
    listing: listing(2, { kind: 'found', firstSeenAt: '2026-01-10T13:00:00.000Z' }),
  },
  { match: match(1, { band: 'weak', score: 0.3 }), listing: listing(1) },
  {
    match: match(3, {
      band: 'weak',
      score: 0.9,
      setAsideReason: 'before-missing',
      reasons: ['Set aside: dated 3 days before she was last seen'],
    }),
    listing: listing(3),
  },
]

const api = (matches: unknown) => ({
  '/api/dogs/7': dog,
  '/api/dogs/7/matches': matches,
  '/api/sources': { items: [source], listingCounts: {} },
})

afterEach(() => window.localStorage.clear())

describe('the dog page', () => {
  it("shows the day the dog was last seen on this computer's clock, not UTC's", async () => {
    // Half past eleven at night here, whatever zone the test runs in. West of UTC the stored
    // moment is already the next day, and the page must still say the 8th.
    const lateEvening = new Date(2026, 0, 8, 23, 30).toISOString()
    fakeApi({ ...api({ items: [], ranAt: RAN }), '/api/dogs/7': { ...dog, lastSeenAt: lateEvening } })
    renderAt('/dogs/7')
    expect(await screen.findByText(/last seen in Quuxville, 2026-01-08/)).toBeTruthy()
  })

  it('shows the dog, then its ranked synthetic listings with their bands and reasons', async () => {
    fakeApi(api({ items, ranAt: RAN }))
    renderAt('/dogs/7')
    expect(await screen.findByRole('heading', { name: 'Zorbulon' })).toBeTruthy()
    expect(screen.getByText(/last seen in Quuxville, 2026-01-08/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Edit/ }).getAttribute('href')).toBe('/find/7')
    expect(screen.getByRole('button', { name: 'Mark found' })).toBeTruthy()

    const ranked = screen.getByRole('heading', { name: 'Ranked listings (2)' }).nextElementSibling as HTMLElement
    const cards = within(ranked)
      .getAllByRole('listitem')
      .filter((li) => li.classList.contains('listing-card'))
    expect(cards).toHaveLength(2)
    expect(within(cards[0] as HTMLElement).getByText('Strong')).toBeTruthy()
    expect(within(cards[0] as HTMLElement).getByText('Found 3 km from where she was last seen')).toBeTruthy()
    expect(within(cards[0] as HTMLElement).getByText('Breed: zorbulon hound, the same')).toBeTruthy()
    expect(within(cards[1] as HTMLElement).getByText('Weak')).toBeTruthy()
    expect(within(cards[1] as HTMLElement).getByText('Reason for listing 1')).toBeTruthy()
    expect(
      screen.getByText('A ranking is not an identification. Go and see any dog that might be yours, in person.'),
    ).toBeTruthy()
  })

  it('keeps set-aside listings on the page, collapsed, each with its reason', async () => {
    fakeApi(api({ items, ranAt: RAN }))
    renderAt('/dogs/7')
    const summary = await screen.findByText(/^Set aside \(1\)/)
    const details = summary.closest('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(within(details).getByText('Set aside: dated 3 days before she was last seen')).toBeTruthy()
    expect(
      within(details)
        .getByRole('link', { name: /Open the original post/ })
        .getAttribute('href'),
    ).toBe('https://shelter.example.com/animals/Z-3')
  })

  it('never shows a score or a percent, and never claims an identification', async () => {
    fakeApi(api({ items, ranAt: RAN }))
    const { container } = renderAt('/dogs/7')
    await screen.findByRole('heading', { name: 'Zorbulon' })
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/%|0\.8765|0\.9\b|0\.3\b|87\.6|score/i)
    expect(text).not.toMatch(/match found|found your dog|identified/i)
  })

  it('marks listings first seen since the last visit as new, with the visit kept in the browser', async () => {
    window.localStorage.setItem('jillandseek:dog-visit:7', '2026-01-10T12:30:00.000Z')
    fakeApi(api({ items, ranAt: RAN }))
    renderAt('/dogs/7')
    const marker = await screen.findByText('New since your last visit')
    expect(marker.closest('li')?.textContent).toContain('Found 3 km')
    expect(screen.getAllByText('New since your last visit')).toHaveLength(1)
    expect(window.localStorage.getItem('jillandseek:dog-visit:7')).not.toBe('2026-01-10T12:30:00.000Z')
  })

  it('re-runs matching from its button and shows when it last ran', async () => {
    const urls = fakeApi(api({ items, ranAt: RAN }))
    renderAt('/dogs/7')
    expect(await screen.findByText(/^Matching last ran /)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Re-run matching now' }))
    expect(await screen.findByText('Matching ran again.')).toBeTruthy()
    await waitFor(() => expect(urls.filter((u) => u === '/api/dogs/7/matches').length).toBe(2))
  })

  it('says when there are no listings yet', async () => {
    fakeApi(api({ items: [], ranAt: null }))
    renderAt('/dogs/7')
    expect(await screen.findByText('No listings yet. The sweep runs every 30 minutes.')).toBeTruthy()
  })

  it('says so when the API fails', async () => {
    fakeApi({})
    renderAt('/dogs/7')
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
  })
})

describe('the line about the dog’s own town (#95)', () => {
  // A made-up dog last seen in a town with no listing, placed at lat 0, lon 0.
  const placed = { ...dog, lastSeenTown: 'Example Town', lat: 0, lon: 0, placePrecision: 'town' }
  const strays = {
    ...source,
    id: 'quux-strays',
    name: 'Quux Animal Control: stray dogs',
    region: 'Quuxville',
    access: 'automatic',
    collector: 'quux-strays',
    checkedOn: '2026-01-01',
    checkNote: 'A made-up entry.',
  }
  const lostReports = {
    ...strays,
    id: 'quux-lost',
    name: 'Quux Animal Control: dogs reported lost',
    listingKinds: ['lost'],
  }
  const at = (id: number, extra: Record<string, unknown>) => ({ match: match(id), listing: listing(id, extra) })
  const show = (items: unknown[], sources: unknown[] = [source, strays, lostReports]) => {
    fakeApi({
      ...api({ items, ranAt: RAN }),
      '/api/dogs/7': placed,
      '/api/sources': { items: sources, listingCounts: {} },
    })
    renderAt('/dogs/7')
  }
  const note = async () => screen.findByRole('note', { name: 'What is held from Example Town' })

  it('says none was found in the town, how far the nearest was, and which lists are read', async () => {
    // About 40 km and about 100 km north of the dog's town.
    show([
      at(1, { town: 'Quuxville', lat: 0.36, lon: 0, placePrecision: 'town' }),
      at(2, { town: 'Zorbulon Falls', lat: 0.9, lon: 0, placePrecision: 'town' }),
    ])
    const line = await note()
    expect(line.textContent).toContain(
      'None of these dogs was found in Example Town. The nearest was about 40 km away.',
    )
    // The lists read for found dogs and the place they cover; the lost reports are left out.
    expect(line.textContent).toContain('The one list Jill and Seek reads by itself covers only Quuxville')
    expect(line.textContent).toContain('Quux Animal Control: stray dogs')
    expect(line.textContent).not.toContain('dogs reported lost')
    const link = within(line).getByRole('link', { name: /Find who holds the dogs found in Example Town/ })
    expect(link.getAttribute('href')).toBe('/sources?find=Example%20Town')
    // What is held, never that the dog isn't there.
    expect(line.textContent).not.toMatch(/not there|isn.t there|not found/i)
    // Above the ranked listings.
    const heading = screen.getByRole('heading', { name: 'Ranked listings (2)' })
    expect(heading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('names the places, not each list, when many lists in several places are read (#31)', async () => {
    const places = ['Quuxville', 'Zorbulon Falls', 'Blorp Lake', 'Florp City', 'Quux Rapids']
    const lists = places.map((region, i) => ({
      ...strays,
      id: `list-${i}`,
      name: `Shelter ${i}: adoptable dogs`,
      region,
    }))
    show([at(1, { town: 'Quuxville', lat: 0.36, lon: 0, placePrecision: 'town' })], [...lists, lostReports])
    const line = await note()
    expect(line.textContent).toContain(
      'The 5 lists Jill and Seek reads by itself cover only these places: Quuxville, Zorbulon Falls, Blorp Lake, Florp City and Quux Rapids.',
    )
    expect(line.textContent).not.toContain('adoptable dogs')
  })

  it('is not shown when a listing still at its source is from the dog’s town', async () => {
    show([at(1, { town: 'Example Town' }), at(2, { town: 'Quuxville' })])
    expect(await screen.findByRole('heading', { name: 'Ranked listings (2)' })).toBeTruthy()
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('counts listings that give no place apart, and leaves the distance out when none is placed', async () => {
    show([at(1, { town: null }), at(2, { town: null }), at(3, { town: 'Quuxville' })])
    const line = await note()
    expect(line.textContent).toContain(
      'None of these dogs is listed as found in Example Town, and 2 give no town at all.',
    )
    expect(line.textContent).not.toContain('km')
  })

  it('still shows when one from the town is gone from its source, and without the lists when they can’t load', async () => {
    show([at(1, { town: 'Example Town', goneAt: '2026-01-09T12:00:00.000Z' })], [])
    const line = await note()
    expect(line.textContent).toContain('None of these dogs was found in Example Town.')
    expect(line.textContent).not.toContain('reads by itself')
  })
})

describe('comparing photos (#93)', () => {
  const PHOTO = `${'ab'.repeat(16)}.png`
  const withPhoto = { ...dog, photos: [PHOTO] }
  const snap = (id: number) => [`https://shelter.example.com/photos/Z-${id}.jpg`]
  const show = (items: unknown[], shownDog: unknown = withPhoto) => {
    fakeApi({ ...api({ items, ranAt: RAN }), '/api/dogs/7': shownDog })
    renderAt('/dogs/7')
  }
  const card = (heading: string) =>
    screen
      .getAllByRole('listitem')
      .find((li) => li.classList.contains('listing-card') && li.textContent?.includes(heading)) as HTMLElement

  it('opens the dog’s photo beside a strong or possible listing’s, inside its card, and closes it', async () => {
    show([
      {
        match: match(2),
        listing: listing(2, { photoUrls: snap(2), traits: { ...listing(2).traits, breeds: ['quux strong'] } }),
      },
      {
        match: match(4, { band: 'possible', score: 0.5 }),
        listing: listing(4, { photoUrls: snap(4), traits: { ...listing(4).traits, breeds: ['quux possible'] } }),
      },
    ])
    await screen.findByRole('heading', { name: 'Ranked listings (2)' })
    const strong = card('quux strong')
    const button = within(strong).getByRole('button', { name: 'Compare photos' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    const pair = within(strong).getByRole('region', { name: 'The two photos side by side' })
    expect(button.getAttribute('aria-controls')).toBe(pair.id)
    expect(within(pair).getByRole('img', { name: 'The missing dog' }).getAttribute('src')).toBe(
      `/api/dogs/7/photos/${PHOTO}`,
    )
    expect(within(pair).getByRole('img', { name: 'This listing' }).getAttribute('src')).toBe(snap(2)[0])
    // The standing note stays in view with the pair.
    expect(within(pair).getByText(/A ranking is not an identification/)).toBeTruthy()
    // The other card is not opened by it.
    expect(within(card('quux possible')).queryByRole('region')).toBeNull()
    fireEvent.click(within(strong).getByRole('button', { name: 'Hide the photos' }))
    expect(within(strong).queryByRole('region')).toBeNull()
    expect(within(card('quux possible')).getByRole('button', { name: 'Compare photos' })).toBeTruthy()
  })

  it('offers no comparison on a weak or set-aside match, or when either side has no photo', async () => {
    show([
      { match: match(2, { band: 'weak', score: 0.3 }), listing: listing(2, { photoUrls: snap(2) }) },
      { match: match(1), listing: listing(1) },
      {
        match: match(3, { setAsideReason: 'before-missing', band: 'weak', reasons: ['Set aside: made up'] }),
        listing: listing(3, { photoUrls: snap(3) }),
      },
    ])
    await screen.findByRole('heading', { name: 'Ranked listings (2)' })
    expect(screen.queryByRole('button', { name: 'Compare photos' })).toBeNull()
  })

  it('offers no comparison when the dog has no photo', async () => {
    show([{ match: match(2), listing: listing(2, { photoUrls: snap(2) }) }], dog)
    await screen.findByRole('heading', { name: 'Ranked listings (1)' })
    expect(screen.queryByRole('button', { name: 'Compare photos' })).toBeNull()
  })
})
