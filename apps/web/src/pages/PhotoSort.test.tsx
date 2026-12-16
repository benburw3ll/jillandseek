import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeApi, listing, renderAt, source } from '../test/render.tsx'

// "Closest photo first" on a made-up dog's page (ADR-0011). Nothing here is a real dog or post.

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

const RAN = '2026-01-10T12:30:00.000Z'
const match = (listingId: number, band: string) => ({
  dogId: 7,
  listingId,
  score: 0.5,
  band,
  reasons: [`Reason for listing ${listingId}`],
  setAsideReason: null,
  computedAt: RAN,
})
const items = [1, 2, 3].map((id) => ({
  match: match(id, id === 1 ? 'strong' : 'weak'),
  listing: listing(id, { url: `https://shelter.example.com/animals/Z-${id}` }),
}))

const api = (photoOrder: unknown) => ({
  '/api/dogs/7': dog,
  '/api/dogs/7/matches': { items, ranAt: RAN },
  '/api/sources': { items: [source], listingCounts: {} },
  '/api/dogs/7/photo-order': photoOrder,
})

const cardOrder = () =>
  within(screen.getByRole('heading', { name: 'Ranked listings (3)' }).parentElement as HTMLElement)
    .getAllByText(/^Reason for listing/)
    .map((el) => el.textContent)

describe('closest photo first', () => {
  it('moves the cards only when picked, says how many photos were compared, and never how close', async () => {
    fakeApi(api({ offered: true, order: [3, 1], compared: 2, from: 1 }))
    const { container } = renderAt('/dogs/7')
    const choice = await screen.findByRole('radio', { name: 'Closest photo first' })
    expect(cardOrder()).toEqual(['Reason for listing 1', 'Reason for listing 2', 'Reason for listing 3'])
    expect(screen.getByText(/2 listings' photos compared with your dog's photo\./)).toBeTruthy()

    fireEvent.click(choice)
    expect(cardOrder()).toEqual(['Reason for listing 3', 'Reason for listing 1', 'Reason for listing 2'])
    // The bands stay as they were, and nothing says the dogs look alike.
    expect(screen.getAllByText('Strong')).toHaveLength(1)
    expect(container.textContent ?? '').not.toMatch(/alike|same dog|similar|%/i)

    fireEvent.click(screen.getByRole('radio', { name: 'Best match first' }))
    expect(cardOrder()[0]).toBe('Reason for listing 1')
  })

  it('is not offered without the model or a print to compare from', async () => {
    fakeApi(api({ offered: false }))
    renderAt('/dogs/7')
    await screen.findByRole('heading', { name: 'Ranked listings (3)' })
    expect(screen.queryByRole('radio', { name: 'Closest photo first' })).toBeNull()
  })
})
