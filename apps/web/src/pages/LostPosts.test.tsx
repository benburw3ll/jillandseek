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

type Item = ReturnType<typeof pairOf>

const list = (
  items: Item[],
  lostPosts: number,
  run: { compared: number; kept: number } | null,
  counts: { pairs?: number; pairedLostPosts?: number } = {},
) => ({
  items,
  counts: {
    lostPosts,
    others: 40,
    pairs: items.length,
    pairedLostPosts: new Set(items.map((i) => i.pair.lostListingId)).size,
    ...counts,
  },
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

/** Each lost post's block on the page, in order. */
const groups = () => screen.queryAllByRole('listitem').filter((li) => li.classList.contains('lost-group'))

/** The pair cards a lost post's block shows, in order: the first few, then the rest once shown. */
const pairCards = (group: HTMLElement) =>
  within(group)
    .queryAllByRole('list', { name: /^Its (other )?likely pairs/ })
    .flatMap((ol) => Array.from(ol.children) as HTMLElement[])

const openLinks = (el: HTMLElement) =>
  within(el)
    .getAllByRole('link', { name: /Open the original post/ })
    .map((a) => a.getAttribute('href'))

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

  it('draws each lost post once with its pairs under it, best first, each with its band and reasons', async () => {
    // As the API answers: grouped by lost post, the lost posts by their best pair.
    const items = [
      pairOf(5, 2, { reasons: ['Lost 2 km from where this one was taken in', 'Breed: zorbulon hound in both'] }),
      pairOf(5, 3, { band: 'possible', score: 0.41 }),
      pairOf(6, 4, { band: 'possible', score: 0.52 }),
    ]
    fakePairsApi(list(items, 2, { compared: 80, kept: 3 }), undefined, [source, board])
    const { container } = renderAt('/lost-posts')
    expect(await screen.findByRole('heading', { name: 'Pairs by lost post' })).toBeTruthy()
    expect(screen.getByText('2 lost posts have a likely pair, 3 pairs in all.')).toBeTruthy()

    const [first, second] = groups() as [HTMLElement, HTMLElement]
    expect(groups()).toHaveLength(2)
    expect(within(first).getByText('Lost post')).toBeTruthy()
    expect(within(first).getByText('2 likely pairs')).toBeTruthy()
    expect(within(second).getByText('1 likely pair')).toBeTruthy()

    // The lost post is drawn once, first, from its own board; then its pairs, best first.
    expect(openLinks(first)).toEqual([
      'https://board.example.org/lost/L-5',
      'https://shelter.example.com/animals/Z-2',
      'https://shelter.example.com/animals/Z-3',
    ])
    expect(screen.getAllByRole('link', { name: /Open the original post/ }).map((a) => a.getAttribute('href'))).toEqual([
      'https://board.example.org/lost/L-5',
      'https://shelter.example.com/animals/Z-2',
      'https://shelter.example.com/animals/Z-3',
      'https://board.example.org/lost/L-6',
      'https://shelter.example.com/animals/Z-4',
    ])
    expect(within(first).getByText('Quuxville Lost Dog Board', { exact: false })).toBeTruthy()

    const [best, next] = pairCards(first) as [HTMLElement, HTMLElement]
    expect(pairCards(first)).toHaveLength(2)
    expect(within(best).getByText('Strong').className).toBe('band band--strong')
    expect(within(best).getByText('Found', { selector: 'strong' })).toBeTruthy()
    expect(within(next).getByText('Possible').className).toBe('band band--possible')
    const reasons = within(best).getByRole('list', { name: 'Why they are paired' })
    expect(
      within(reasons)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Lost 2 km from where this one was taken in', 'Breed: zorbulon hound in both'])
    // A lost post with three pairs or fewer has no button.
    expect(within(first).queryByRole('button')).toBeNull()

    const text = container.textContent ?? ''
    expect(text).not.toMatch(/%|0\.8765|0\.41|0\.52|score/i)
    expect(text).not.toMatch(/match found|identified|the same dog|is your dog/i)
  })

  it('opens the lost post’s photo beside the other listing’s, and offers it only when both have one (#93)', async () => {
    const lost = { ...lostPost(5), photoUrls: ['https://board.example.org/photos/L-5.jpg'] }
    const best = pairOf(5, 2)
    const items = [
      { ...best, lost, listing: { ...best.listing, photoUrls: ['https://shelter.example.com/photos/Z-2.jpg'] } },
      { ...pairOf(5, 3, { band: 'possible', score: 0.41 }), lost },
    ]
    fakePairsApi(list(items, 1, { compared: 40, kept: 2 }), undefined, [source, board])
    renderAt('/lost-posts')
    await screen.findByRole('heading', { name: 'Pairs by lost post' })
    const [withPhoto, without] = pairCards(groups()[0] as HTMLElement) as [HTMLElement, HTMLElement]
    expect(within(without).queryByRole('button', { name: 'Compare photos' })).toBeNull()
    fireEvent.click(within(withPhoto).getByRole('button', { name: 'Compare photos' }))
    const pair = within(withPhoto).getByRole('region', { name: 'The two photos side by side' })
    expect(within(pair).getByRole('img', { name: 'The lost post' }).getAttribute('src')).toBe(
      'https://board.example.org/photos/L-5.jpg',
    )
    expect(within(pair).getByRole('img', { name: 'This listing' }).getAttribute('src')).toBe(
      'https://shelter.example.com/photos/Z-2.jpg',
    )
    expect(
      within(pair).getByText('A pair is a ranking, not an identification. Go and see the dog, in person.'),
    ).toBeTruthy()
  })

  it('shows a lost post’s best three pairs and a button that shows and hides the rest', async () => {
    const items = [11, 12, 13, 14, 15].map((id) => pairOf(5, id))
    fakePairsApi(list(items, 1, { compared: 40, kept: 5 }), undefined, [source, board])
    renderAt('/lost-posts')
    const button = await screen.findByRole('button', { name: 'Show the other 2 pairs' })
    const [group] = groups() as [HTMLElement]
    expect(within(group).getByText('5 likely pairs')).toBeTruthy()
    expect(pairCards(group)).toHaveLength(3)
    expect(openLinks(group)).toEqual([
      'https://board.example.org/lost/L-5',
      'https://shelter.example.com/animals/Z-11',
      'https://shelter.example.com/animals/Z-12',
      'https://shelter.example.com/animals/Z-13',
    ])

    // The site's own button, reached by Tab, says whether the rest show and which list it opens.
    expect(button.tagName).toBe('BUTTON')
    expect(button.className).toBe('text-button')
    expect(button.getAttribute('tabindex')).toBeNull()
    button.focus()
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    const controls = button.getAttribute('aria-controls') ?? ''
    expect(controls).not.toBe('')

    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.textContent).toBe('Hide the other 2 pairs')
    const rest = within(group).getByRole('list', { name: 'Its other likely pairs' })
    expect(rest.id).toBe(controls)
    // The rest follow the button, so Tab reaches them next.
    expect(button.compareDocumentPosition(rest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(pairCards(group)).toHaveLength(5)
    expect(openLinks(rest)).toEqual([
      'https://shelter.example.com/animals/Z-14',
      'https://shelter.example.com/animals/Z-15',
    ])

    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(pairCards(group)).toHaveLength(3)
    expect(document.activeElement).toBe(button)
  })

  it('says when only the lost posts with the best pairs are shown', async () => {
    fakePairsApi(list([pairOf(5, 2), pairOf(6, 3)], 9, { compared: 360, kept: 14 }, { pairs: 14, pairedLostPosts: 7 }))
    renderAt('/lost-posts')
    expect(await screen.findByText('7 lost posts have a likely pair, 14 pairs in all.')).toBeTruthy()
    expect(
      screen.getByText('Only the 2 lost posts with the best pairs are shown, each with all its pairs.'),
    ).toBeTruthy()
    expect(groups()).toHaveLength(2)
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
    expect(screen.getByText('1 lost post has a likely pair, 1 pair in all.')).toBeTruthy()
    expect(screen.getByText(/: 40 comparisons, 1 pair kept\.$/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Search again' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('keeps the list and says so when searching again fails', async () => {
    fakePairsApi(list([pairOf(5, 2)], 1, { compared: 40, kept: 1 }), async () => json({ error: { code: 'x' } }, 500))
    renderAt('/lost-posts')
    fireEvent.click(await screen.findByRole('button', { name: 'Search again' }))
    expect(await screen.findByText('The search could not run. Check that Jill and Seek is running.')).toBeTruthy()
    expect(groups()).toHaveLength(1)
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
