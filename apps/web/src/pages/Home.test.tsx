import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import memorial from '../content/memorial.md?raw'
import { fakeApi, renderAt } from '../test/render.tsx'
import { readMemorial } from './Home.tsx'

describe('Home', () => {
  it('is the search itself, with no intro and no button to another page, above the memorial block', () => {
    const urls = fakeApi({ '/api/dogs': { items: [] } })
    const { container } = renderAt('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Find a dog' })).toBeTruthy()
    expect(screen.getByRole('form', { name: 'A new missing dog' })).toBeTruthy()
    expect(screen.getByLabelText('Minnesota town')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy()
    expect(screen.queryByText(/lost-dog finder for Minnesota/)).toBeNull()
    expect(container.querySelector('a[href="/find"]')).toBeNull()
    const block = screen.getByRole('region', { name: /Placeholder/ })
    expect(block.textContent).toContain("Placeholder: the owner's words about Jill go here.")
    // The form comes before the memorial block, and the page asks only its own server.
    const form = screen.getByRole('form', { name: 'A new missing dog' })
    expect(form.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(urls.every((u) => u.startsWith('/api/'))).toBe(true)
  })

  it('reads the memorial from its one content file, which holds placeholder text', () => {
    const { heading, paragraphs } = readMemorial(memorial)
    expect(heading).toMatch(/^Placeholder/)
    expect(paragraphs.every((p) => p.startsWith('Placeholder'))).toBe(true)
    expect(readMemorial('<!-- note -->\n\n# Zorbulon\n\nOne.\n\nTwo.')).toEqual({
      heading: 'Zorbulon',
      paragraphs: ['One.', 'Two.'],
    })
  })

  it("keeps the small line over a title out of the title's words: the styles draw it from an attribute", () => {
    fakeApi({ '/api/dogs': { items: [] } })
    renderAt('/')
    const title = screen.getByRole('heading', { level: 1 })
    expect(title.textContent).toBe('Find a dog')
    expect(title.getAttribute('data-kicker')).toBe('Mission')
    // The numbers and brackets the styles add are not in the page either.
    expect(screen.getByRole('navigation', { name: 'Main' }).textContent).toBe(
      'Find a dogListingsLost postsContact sheetAdd a postSources',
    )
  })

  it("names the day a saved dog was last seen on this computer's clock, not UTC's", async () => {
    // Half past eleven at night here, whatever zone the test runs in: a made-up dog.
    const lateEvening = new Date(2026, 0, 8, 23, 30).toISOString()
    const saved = {
      id: 7,
      label: 'Zorbulon',
      lastSeenAt: lateEvening,
      lastSeenTown: 'Quuxville',
      lastSeenPlace: null,
      lat: null,
      lon: null,
      placePrecision: 'unknown',
      traits: { breeds: [], colors: [], size: 'unknown', sex: 'unknown', age: 'unknown' },
      marks: null,
      notes: null,
      photos: [],
      status: 'missing',
      foundAt: null,
      createdAt: lateEvening,
      updatedAt: lateEvening,
    }
    fakeApi({ '/api/dogs': { items: [saved] } })
    renderAt('/')
    expect(await screen.findByText(/Last seen in Quuxville, 2026-01-08/)).toBeTruthy()
  })

  it('has the header and navigation, marking the current page', () => {
    fakeApi({})
    renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const names = [...nav.querySelectorAll('a')].map((a) => a.textContent)
    expect(names).toEqual(['Find a dog', 'Listings', 'Lost posts', 'Contact sheet', 'Add a post', 'Sources'])
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Find a dog')
  })
})

describe('Find a dog', () => {
  it('holds the form for a missing dog, and an old link to /find lands on it', () => {
    fakeApi({ '/api/dogs': { items: [] } })
    renderAt('/find')
    expect(screen.getByRole('heading', { level: 1, name: 'Find a dog' })).toBeTruthy()
    expect(screen.getByLabelText('Minnesota town')).toBeTruthy()
  })
})
