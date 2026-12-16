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

/**
 * A fake API that answers by method and address, the query included, and records each request
 * for the pairs. Sources answer one made-up source; any other address answers 404.
 */
function fakeRoutes(routes: Record<string, (body: unknown) => Response | Promise<Response>>) {
  const sent: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${String(input)}`
    if (route.includes(' /api/pairs') && !route.includes('photo-order')) sent.push(route)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    const answer = routes[route]
    if (answer) return answer(body)
    if (route === 'GET /api/sources') return json({ items: [source], listingCounts: {} })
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
    // A lost post with three pairs or fewer has no button that shows the rest.
    expect(within(first).queryByRole('button', { name: /^Show the other/ })).toBeNull()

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

  it("says when a paired dog is on a pound's adoptable list, and when an adopter is waiting (#102)", async () => {
    const onList = (id: number, pending: boolean) => ({
      ...pairOf(1, id),
      listing: listing(id, { kind: 'shelter-stray', adoptable: { since: '2026-01-08T18:00:00.000Z', pending } }),
    })
    fakePairsApi(list([onList(2, false), onList(3, true), pairOf(1, 4)], 1, { compared: 3, kept: 3 }))
    renderAt('/lost-posts')
    const [group] = await waitFor(() => {
      const found = groups()
      expect(found).toHaveLength(1)
      return found
    })
    const lines = pairCards(group as HTMLElement).map(
      (card) => card.querySelector('.listing-card__adoptable')?.textContent,
    )
    expect(lines).toEqual([
      'On the adoptable list since 2026-01-08: an adopter may be waiting. Go and see the dog soon, in person.',
      'On the adoptable list since 2026-01-08: an adopter is waiting. Go and see the dog soon, in person.',
      undefined,
    ])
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

  it('reaches every lost post a page at a time, and the address keeps the page', async () => {
    const counts = { pairs: 60, pairedLostPosts: 51 }
    const run = { compared: 3000, kept: 60 }
    const sent = fakeRoutes({
      'GET /api/pairs': () => json({ ...list([pairOf(5, 2)], 60, run, counts), page: { at: 1, of: 2 } }),
      'GET /api/pairs?page=2': () => json({ ...list([pairOf(6, 3)], 60, run, counts), page: { at: 2, of: 2 } }),
    })
    renderAt('/lost-posts?page=2')
    expect(await screen.findByText('Page 2 of 2')).toBeTruthy()
    expect(openLinks(groups()[0] as HTMLElement)[0]).toBe('https://board.example.org/lost/L-6')
    expect(screen.queryByRole('link', { name: 'Next page' })).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Previous page' }))
    expect(await screen.findByText('Page 1 of 2')).toBeTruthy()
    expect(openLinks(groups()[0] as HTMLElement)[0]).toBe('https://board.example.org/lost/L-5')
    // The new page opens at its list.
    await waitFor(() => expect(document.activeElement?.id).toBe('lost-posts-list'))
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/lost-posts?page=2')
    expect(sent).toEqual(['GET /api/pairs?page=2', 'GET /api/pairs'])
  })

  it('offers a message to copy once a pair is called likely, and not before', async () => {
    const likely = { verdict: 'likely', note: '', decidedAt: RAN }
    fakeRoutes({
      'GET /api/pairs': () => json(list([pairOf(5, 2)], 1, { compared: 80, kept: 1 })),
      'POST /api/pairs/5/2/verdict': () => json(likely),
    })
    renderAt('/lost-posts')
    await screen.findByText('1 lost post has a likely pair, 1 pair in all.')
    expect(screen.queryByRole('button', { name: 'Write a message' })).toBeNull()
    const [card] = pairCards(groups()[0] as HTMLElement) as [HTMLElement]
    fireEvent.click(within(card).getByRole('button', { name: 'Likely' }))
    fireEvent.click(await within(card).findByRole('button', { name: 'Write a message' }))
    const both = within(screen.getByRole('region', { name: 'Messages to copy' })).getAllByRole('textbox')
    expect(both).toHaveLength(2)
  })

  it('rules a pair out with a note: it leaves at once, the count says so, and a switch shows it again', async () => {
    const run = { compared: 80, kept: 2 }
    const ruled = { verdict: 'not-it', note: 'Its eyes are blue', decidedAt: RAN }
    const items = [pairOf(5, 2), pairOf(5, 3, { band: 'possible', score: 0.41 })]
    const bodies: unknown[] = []
    fakeRoutes({
      'GET /api/pairs': () => json(list(items, 1, run)),
      'POST /api/pairs/5/2/verdict': (body) => {
        bodies.push(body)
        return json(ruled)
      },
      'GET /api/pairs?ruledOut=true': () =>
        json({
          ...list([items[1] as Item, { ...(items[0] as Item), verdict: ruled } as Item], 1, run, { pairs: 1 }),
          verdicts: { ruledOut: 1, maybe: 0, likely: 0 },
        }),
    })
    renderAt('/lost-posts')
    await screen.findByText('1 lost post has a likely pair, 2 pairs in all.')
    const group = groups()[0] as HTMLElement
    const [best] = pairCards(group) as [HTMLElement]
    fireEvent.change(within(best).getByLabelText(/^Note/), { target: { value: 'Its eyes are blue' } })
    fireEvent.click(within(best).getByRole('button', { name: 'Not this dog' }))

    await waitFor(() => expect(pairCards(group)).toHaveLength(1))
    expect(bodies).toEqual([{ verdict: 'not-it', note: 'Its eyes are blue' }])
    expect(screen.getByText('1 lost post has a likely pair, 1 pair in all.')).toBeTruthy()
    expect(screen.getByText('1 pair is ruled out by eye.')).toBeTruthy()
    // The focus goes on to the next pair's verdicts.
    expect(document.activeElement?.id).toBe('verdict-5-3')

    fireEvent.click(screen.getByRole('switch', { name: 'Show ruled-out pairs' }))
    expect(await screen.findByText('Its eyes are blue')).toBeTruthy()
    const shown = pairCards(groups()[0] as HTMLElement)
    expect(
      within(shown[1] as HTMLElement)
        .getByRole('button', { name: 'Not this dog' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(within(groups()[0] as HTMLElement).getByText('1 likely pair · 1 ruled out')).toBeTruthy()
  })

  it('shows the newest answer when an older one comes late, and searches again with the switch as it is', async () => {
    const run = { compared: 80, kept: 2 }
    const all = list([pairOf(5, 2), pairOf(6, 3)], 2, run)
    const crossOnly = list([pairOf(6, 3)], 2, run)
    let late: (res: Response) => void = () => {}
    let searched: (res: Response) => void = () => {}
    let crossAsked = 0
    const sent = fakeRoutes({
      'GET /api/pairs': () => json(all),
      'GET /api/pairs?crossSite=true': () => {
        crossAsked++
        return crossAsked === 1 ? new Promise<Response>((resolve) => (late = resolve)) : json(crossOnly)
      },
      'POST /api/pairs': () => new Promise<Response>((resolve) => (searched = resolve)),
    })
    renderAt('/lost-posts')
    await screen.findByText('2 lost posts have a likely pair, 2 pairs in all.')
    const crossSite = screen.getByRole('switch', { name: 'Only pairs across two sites' })

    // On, then off before the first answer: that answer comes last and is not shown.
    fireEvent.click(crossSite)
    fireEvent.click(crossSite)
    await waitFor(() => expect(sent.filter((r) => r === 'GET /api/pairs')).toHaveLength(2))
    late(json(crossOnly))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect((crossSite as HTMLInputElement).checked).toBe(false)
    expect(groups()).toHaveLength(2)
    expect(screen.getByText('2 lost posts have a likely pair, 2 pairs in all.')).toBeTruthy()

    // Searching again while the switch is turned on: the fresh pairs are fetched as the switch is now.
    fireEvent.click(screen.getByRole('button', { name: 'Search again' }))
    fireEvent.click(crossSite)
    await screen.findByText('Only the pairs across two sites show: 1 pair under 1 lost post.')
    searched(json(all))
    expect(await screen.findByText('The search ran again.')).toBeTruthy()
    expect(sent.at(-1)).toBe('GET /api/pairs?crossSite=true')
    expect(groups()).toHaveLength(1)
  })

  it('sends the focus to the next lost post’s heading after a delete, then to the page’s', async () => {
    const saved = (id: number) =>
      listing(id, { sourceId: 'saved-posts', url: `https://board.example.org/lost/${id}`, kind: 'lost' })
    const item = (lostId: number, otherId: number) => ({ ...pairOf(lostId, otherId), lost: saved(lostId) })
    const run = { compared: 4, kept: 2 }
    let held = list([item(5, 2), item(6, 3)], 2, run)
    fakeRoutes({
      'GET /api/pairs': () => json(held),
      'DELETE /api/posts/5': () => {
        held = list([item(6, 3)], 1, run)
        return new Response(null, { status: 204 })
      },
      'POST /api/posts/6/reunited': () => {
        held = list([], 0, run)
        return json({ ...saved(6), reunitedAt: RAN })
      },
    })
    renderAt('/lost-posts')
    await screen.findByText('2 lost posts have a likely pair, 2 pairs in all.')
    const first = groups()[0] as HTMLElement
    fireEvent.click(within(first).getByRole('button', { name: 'Delete this lost post' }))
    fireEvent.click(within(first).getByRole('button', { name: 'Delete this lost post' }))
    await waitFor(() => expect(document.activeElement?.id).toBe('lost-post-6'))
    expect(screen.getByText('The saved post is deleted, with its pairs.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Mark reunited this lost post' }))
    await waitFor(() => expect(document.activeElement?.id).toBe('lost-posts-title'))
  })

  it('names the list by the order picked: best first, or closest photo first', async () => {
    fakeRoutes({
      'GET /api/pairs': () => json(list([pairOf(77, 2), pairOf(77, 3)], 1, { compared: 40, kept: 2 })),
      'GET /api/pairs/photo-order': () =>
        json({ offered: true, posts: [{ lostId: 77, order: [3, 2], compared: 2, from: 1 }] }),
    })
    renderAt('/lost-posts')
    expect(await screen.findByRole('list', { name: 'Its likely pairs, best first' })).toBeTruthy()
    fireEvent.click(await screen.findByRole('radio', { name: 'Closest photo first' }))
    expect(screen.getByRole('list', { name: 'Its likely pairs, closest photo first' })).toBeTruthy()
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
