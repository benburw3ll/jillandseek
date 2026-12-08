import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { listing, renderAt, source } from '../test/render.tsx'

// Made-up lost posts, listings and sources: invented towns, example addresses, no real post or dog.

const RAN = '2026-01-10T12:30:00.000Z'

const board = {
  ...source,
  id: 'quux-board',
  name: 'Quuxville Lost Dog Board',
  url: 'https://board.example.org/',
  region: 'Quuxville',
  listingKinds: ['lost'],
  access: 'automatic',
  collector: 'quux-board',
  checkedOn: '2026-01-01',
  checkNote: 'A made-up check.',
}

const lostPost = (id: number) =>
  listing(id, {
    sourceId: 'quux-board',
    sourceKey: `L-${id}`,
    url: `https://board.example.org/lost/L-${id}`,
    kind: 'lost',
    postedAt: '2026-01-09T08:00:00.000Z',
  })

const pairOf = (lostId: number, otherId: number, extra: Record<string, unknown> = {}) => ({
  pair: {
    lostListingId: lostId,
    listingId: otherId,
    score: 0.8765,
    band: 'strong',
    reasons: [`Reason for listing ${otherId}`],
    computedAt: RAN,
    ...extra,
  },
  lost: lostPost(lostId),
  listing: listing(otherId, { kind: 'found' }),
})

const list = (items: unknown[], lostPosts: number, run: { compared: number; kept: number } | null) => ({
  items,
  counts: { lostPosts, others: 40, pairs: items.length },
  lastRun: run === null ? null : { ranAt: RAN, lostPosts, ...run },
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A fake API that tells a GET from a POST; `post` answers the re-run. Records every request. */
function fakePairsApi(
  get: unknown,
  post: () => Promise<Response> = async () => json(get),
  sources: unknown[] = [source],
) {
  const sent: { method: string; url: string; init: RequestInit | undefined }[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    sent.push({ method, url, init })
    if (url === '/api/pairs') return method === 'POST' ? post() : json(get)
    if (url === '/api/sources') return json({ items: sources, listingCounts: {} })
    return json({ error: { code: 'not-found' } }, 404)
  })
  return sent
}

const pairItems = () => screen.getAllByRole('listitem').filter((li) => li.classList.contains('pair'))

describe('the Lost posts page', () => {
  it('says honestly that no lost posts are held, with a link to the Sources page', async () => {
    fakePairsApi(list([], 0, null))
    renderAt('/lost-posts')
    expect(await screen.findByText('No lost posts are held yet.')).toBeTruthy()
    expect(
      screen.getByText('No source of lost-dog posts is read automatically today, so there is nothing to search.'),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'The Sources page' }).getAttribute('href')).toBe('/sources')
    expect(
      screen.getByText('0 lost posts are searched against 40 other listings. The search has not run yet.'),
    ).toBeTruthy()
  })

  it('says when the lost posts it holds have no likely pair, and when it last ran', async () => {
    fakePairsApi(list([], 3, { compared: 120, kept: 0 }), undefined, [source, board])
    renderAt('/lost-posts')
    expect(await screen.findByText(/^None of the lost posts has a likely pair right now\./)).toBeTruthy()
    expect(
      screen.getByText(
        `3 lost posts are searched against 40 other listings. Last searched ${new Date(RAN).toLocaleString()}: 120 comparisons, 0 pairs kept.`,
      ),
    ).toBeTruthy()
    expect(screen.queryByText('No lost posts are held yet.')).toBeNull()
  })

  it('shows each pair with its band, both listings with their links, and its reasons', async () => {
    const items = [
      pairOf(5, 2, { reasons: ['Lost 2 km from where this one was taken in', 'Breed: zorbulon hound in both'] }),
      pairOf(6, 3, { band: 'possible', score: 0.41 }),
    ]
    fakePairsApi(list(items, 2, { compared: 80, kept: 2 }), undefined, [source, board])
    const { container } = renderAt('/lost-posts')
    expect(await screen.findByRole('heading', { name: 'Pairs (2)' })).toBeTruthy()

    const [first, second] = pairItems() as [HTMLElement, HTMLElement]
    const band = within(first).getByText('Strong')
    expect(band.className).toBe('band band--strong')
    expect(within(second).getByText('Possible').className).toBe('band band--possible')

    // The lost post first, then the other listing, each with its label and a link to its post.
    const labels = within(first)
      .getAllByText(/^(Lost post|Listing)$/)
      .map((p) => p.textContent)
    expect(labels).toEqual(['Lost post', 'Listing'])
    const links = within(first).getAllByRole('link', { name: /Open the original post/ })
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://board.example.org/lost/L-5',
      'https://shelter.example.com/animals/Z-2',
    ])
    expect(within(first).getByText('Quuxville Lost Dog Board', { exact: false })).toBeTruthy()
    expect(within(first).getByText('Found', { selector: 'strong' })).toBeTruthy()

    const reasons = within(first).getByRole('list', { name: 'Why they are paired' })
    expect(
      within(reasons)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Lost 2 km from where this one was taken in', 'Breed: zorbulon hound in both'])

    const text = container.textContent ?? ''
    expect(text).not.toMatch(/%|0\.8765|0\.41|score/i)
    expect(text).not.toMatch(/match found|identified|the same dog|is your dog/i)
  })

  it('searches again from its button, disabled while it runs, and shows the new answer', async () => {
    let answer: (res: Response) => void = () => {}
    const sent = fakePairsApi(list([], 1, null), () => new Promise<Response>((resolve) => (answer = resolve)))
    renderAt('/lost-posts')
    fireEvent.click(await screen.findByRole('button', { name: 'Search again' }))

    const busy = await screen.findByRole('button', { name: 'Searching…' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
    const post = sent.find((r) => r.method === 'POST')
    expect(post?.url).toBe('/api/pairs')
    expect(post?.init?.body).toBe('{}')
    expect((post?.init?.headers ?? {}) as Record<string, string>).toMatchObject({ 'x-jill-and-seek': '1' })

    answer(json(list([pairOf(4, 9)], 1, { compared: 40, kept: 1 })))
    expect(await screen.findByText('The search ran again.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Pairs (1)' })).toBeTruthy()
    expect(screen.getByText(/: 40 comparisons, 1 pair kept\.$/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Search again' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('keeps the list and says so when searching again fails', async () => {
    fakePairsApi(list([pairOf(5, 2)], 1, { compared: 40, kept: 1 }), async () => json({ error: { code: 'x' } }, 500))
    renderAt('/lost-posts')
    fireEvent.click(await screen.findByRole('button', { name: 'Search again' }))
    expect(await screen.findByText('The search could not run. Check that Jill and Seek is running.')).toBeTruthy()
    expect(pairItems()).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: /Open the original post/ })).toHaveLength(2)
  })

  it('says so when the pairs cannot be loaded', async () => {
    vi.stubGlobal('fetch', async () => json({ error: { code: 'internal' } }, 500))
    renderAt('/lost-posts')
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
  })

  it('has its own nav item, between Listings and Sources, current on its page', async () => {
    fakePairsApi(list([], 0, null))
    renderAt('/lost-posts')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const item = within(nav).getByRole('link', { name: 'Lost posts' })
    expect(item.getAttribute('href')).toBe('/lost-posts')
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Lost posts')
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Lost posts' })).toBeTruthy())
  })
})
