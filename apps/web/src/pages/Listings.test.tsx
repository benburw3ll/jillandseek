import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeApi, listing, renderAt, source } from '../test/render.tsx'

// All listings and sources are made up.

const sources = { items: [source], listingCounts: {} }

describe('Listings', () => {
  it('shows its empty state when the API returns nothing', async () => {
    const urls = fakeApi({ '/api/listings': { items: [], nextCursor: null }, '/api/sources': sources })
    renderAt('/listings')
    expect(await screen.findByText(/Listings appear after the first sweep/)).toBeTruthy()
    expect(urls).toContain('/api/listings')
  })

  it('shows a card per listing with its facts, photo and a link to the original post', async () => {
    fakeApi({
      '/api/listings': {
        items: [
          listing(2, { photoUrls: ['https://shelter.example.com/photos/Z-2.jpg'], county: 'Zorbulon' }),
          listing(1, { kind: 'found', placeText: '100 Block Quux St, Quuxville Mn', county: 'Blorp' }),
        ],
        nextCursor: null,
      },
      '/api/sources': sources,
    })
    renderAt('/listings')
    const links = await screen.findAllByRole('link', { name: /Open the original post/ })
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://shelter.example.com/animals/Z-2',
      'https://shelter.example.com/animals/Z-1',
    ])
    // A place whose own words name the town doesn't say the town twice.
    expect(screen.getByText('100 Block Quux St, Quuxville Mn · Blorp County')).toBeTruthy()
    expect(screen.getByText('Found', { selector: 'strong' })).toBeTruthy()
    expect(screen.getAllByText('zorbulon hound')).toHaveLength(2)
    expect(screen.getAllByText('teal')).toHaveLength(2)
    expect(screen.getByText(/Quuxville · Zorbulon County/)).toBeTruthy()
    expect(await screen.findAllByText(/Zorbulon County Shelter/)).toHaveLength(2)
    const img = document.querySelector('img')
    expect(img?.getAttribute('src')).toBe('https://shelter.example.com/photos/Z-2.jpg')
    expect(img?.getAttribute('loading')).toBe('lazy')
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('filters by kind and place through the URL, and asks the API with those filters', async () => {
    const urls = fakeApi({ '/api/listings': { items: [listing(1)], nextCursor: null }, '/api/sources': sources })
    renderAt('/listings?kind=found&town=Quuxville')
    await screen.findAllByRole('link', { name: /Open the original post/ })
    expect(urls).toContain('/api/listings?kind=found&town=Quuxville')
    // The kinds are a row of choices: the URL's kind is the chosen one, and a click filters at once.
    const kinds = within(screen.getByRole('radiogroup', { name: 'Kind' }))
    expect((kinds.getAllByRole('radio') as HTMLInputElement[]).find((r) => r.checked)?.value).toBe('found')
    expect(kinds.getAllByRole('radio')).toHaveLength(6)

    fireEvent.click(kinds.getByLabelText('Shelter stray'))
    await waitFor(() => expect(urls).toContain('/api/listings?kind=shelter-stray&town=Quuxville'))

    fireEvent.change(screen.getByLabelText('County'), { target: { value: 'Zorbulon' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(urls).toContain('/api/listings?kind=shelter-stray&town=Quuxville&county=Zorbulon'))

    fireEvent.click(screen.getByLabelText('Show gone listings'))
    await waitFor(() => expect(urls.at(-1)).toContain('includeGone=true'))
  })

  it('filters by day from its own calendar, keeps the day in the URL, and clears it again', async () => {
    const urls = fakeApi({ '/api/listings': { items: [listing(1)], nextCursor: null }, '/api/sources': sources })
    renderAt('/listings?from=2026-01-05')
    await screen.findAllByRole('link', { name: /Open the original post/ })
    expect(urls).toContain('/api/listings?since=2026-01-05T00%3A00%3A00.000Z')
    const from = screen.getByLabelText('First seen from')
    expect(from.textContent).toBe('Mon, Jan 5, 2026')

    // The calendar opens on the chosen day's month, and a click on a day filters at once.
    fireEvent.click(from)
    const calendar = within(screen.getByRole('dialog', { name: 'Choose a day' }))
    expect(calendar.getByText('January 2026')).toBeTruthy()
    expect(calendar.getByRole('button', { name: 'Monday, January 5, 2026' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(calendar.getByRole('button', { name: 'Friday, January 9, 2026' }))
    await waitFor(() => expect(urls).toContain('/api/listings?since=2026-01-09T00%3A00%3A00.000Z'))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.getByLabelText('First seen from').textContent).toBe('Fri, Jan 9, 2026'))

    fireEvent.click(screen.getByLabelText('First seen from'))
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(urls.at(-1)).toBe('/api/listings'))
    expect(screen.getByLabelText('First seen from').textContent).toBe('Any day')
  })

  it('pages with the cursor, newest first', async () => {
    const urls = fakeApi({ '/api/listings': { items: [listing(3)], nextCursor: 'abc' }, '/api/sources': sources })
    renderAt('/listings')
    fireEvent.click(await screen.findByRole('button', { name: 'Show more listings' }))
    await waitFor(() => expect(urls).toContain('/api/listings?cursor=abc'))
  })

  it('says so when the API fails', async () => {
    fakeApi({})
    renderAt('/listings')
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
  })
})
