import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'
import { fakeApi, listing } from '../test/render.tsx'
import { Sheet } from './Sheet.tsx'
import { onAnotherSite, sheetRows } from './sheetRows.ts'

// Made-up lost posts and candidates: invented breeds and towns, and example addresses for the
// posts and their photos, which load nothing in a test.

const RAN = '2026-01-10T12:30:00.000Z'

const lostPost = (id: number, extra: Record<string, unknown> = {}) =>
  listing(id, {
    sourceId: 'quux-board',
    sourceKey: `L-${id}`,
    url: `https://board.example.org/lost/L-${id}`,
    kind: 'lost',
    postedAt: '2026-01-09T08:00:00.000Z',
    photoUrls: [`https://board.example.org/photos/L-${id}.jpg`],
    traits: { breeds: [`blorp hound ${id}`], colors: ['teal'], size: 'small', sex: 'unknown', age: 'unknown' },
    ...extra,
  })

/** A candidate on the lost post's own board (`same`), or at the made-up shelter. */
const pairOf = (lostId: number, otherId: number, { same = false, band = 'strong', lost = {} } = {}) => ({
  pair: {
    lostListingId: lostId,
    listingId: otherId,
    score: 0.8,
    band,
    reasons: [`Reason for listing ${otherId}`],
    computedAt: RAN,
  },
  lost: lostPost(lostId, lost),
  listing: listing(otherId, {
    kind: same ? 'sighting' : 'found',
    url: same ? `https://www.board.example.org/seen/${otherId}` : `https://shelter.example.com/animals/${otherId}`,
    photoUrls: [`https://shelter.example.com/photos/${otherId}.jpg`],
  }),
})

const answer = (items: ReturnType<typeof pairOf>[]) => ({
  items,
  counts: {
    lostPosts: 4,
    others: 40,
    pairs: items.length,
    pairedLostPosts: new Set(items.map((i) => i.pair.lostListingId)).size,
  },
  lastRun: { ranAt: RAN, lostPosts: 4, compared: 160, kept: items.length },
})

function show(items: ReturnType<typeof pairOf>[]) {
  fakeApi({ '/api/pairs': answer(items) })
  const { hook, searchHook } = memoryLocation({ path: '/sheet' })
  return render(
    <Router hook={hook} searchHook={searchHook}>
      <Sheet />
    </Router>,
  )
}

/** Each row's candidates, in order: the listing's id (read from its photo's address), its kind and band, and its mark. */
const rowsOnScreen = () =>
  [...document.querySelectorAll('.sheet-row')].map((row) =>
    within(row as HTMLElement)
      .queryAllByRole('button', { name: /^Open the pair with/ })
      .map((tile) => {
        const id = /(\d+)\.jpg$/.exec(tile.querySelector('img')?.getAttribute('src') ?? '')?.[1]
        const kind = tile.querySelector('.sheet-caption__kind')?.textContent?.replace('Open the pair with ', '')
        const mark = tile.querySelector('.sheet-elsewhere') ? ', another site' : ''
        return `${id} ${kind} ${tile.querySelector('.band')?.textContent}${mark}`
      }),
  )

describe('the contact sheet (#99)', () => {
  it('shows each lost post with its candidates best first, marks the ones on another site, and can show only those', async () => {
    show([pairOf(1, 11), pairOf(1, 12, { same: true, band: 'possible' }), pairOf(1, 13), pairOf(2, 21, { same: true })])
    expect(await screen.findByText('2 lost posts, 4 candidates shown.')).toBeTruthy()
    const rows = rowsOnScreen()
    expect(rows).toEqual([
      ['11 Found Strong, another site', '12 Sighting Possible', '13 Found Strong, another site'],
      ['21 Sighting Strong'],
    ])
    expect(within(document.querySelector('.sheet-row') as HTMLElement).getByText('blorp hound 1')).toBeTruthy()

    fireEvent.click(screen.getByRole('switch', { name: 'Only candidates on another site' }))
    expect(screen.getByText('1 lost post, 2 candidates shown.')).toBeTruthy()
    expect(rowsOnScreen()).toEqual([['11 Found Strong, another site', '13 Found Strong, another site']])
  })

  it('tells sites apart by their hosts, and keeps six candidates to a row', () => {
    expect(onAnotherSite({ url: 'https://board.example.org/a' }, { url: 'https://www.board.example.org/b' })).toBe(
      false,
    )
    expect(onAnotherSite({ url: 'https://board.example.org/a' }, { url: 'https://shelter.example.com/b' })).toBe(true)
    const many = Array.from({ length: 8 }, (_, i) => pairOf(1, 30 + i))
    const [row] = sheetRows(many as never)
    expect(row?.candidates.map((c) => c.listing.id)).toEqual([30, 31, 32, 33, 34, 35])
    expect(row?.more).toBe(2)
  })

  it('opens a candidate to both photos and the reasons; the arrow keys move and Escape closes', async () => {
    show([pairOf(1, 11), pairOf(1, 12, { same: true }), pairOf(2, 21)])
    const [first] = await screen.findAllByRole('button', { name: /Open the pair with/ })
    fireEvent.click(first as HTMLElement)

    const dialog = screen.getByRole('dialog', { name: 'Lost post 1 of 2, candidate 1 of 2' })
    expect(document.activeElement).toBe(dialog)
    expect(within(dialog).getByRole('img', { name: 'The lost post' }).getAttribute('src')).toBe(
      'https://board.example.org/photos/L-1.jpg',
    )
    expect(within(dialog).getByRole('img', { name: 'The candidate' }).getAttribute('src')).toBe(
      'https://shelter.example.com/photos/11.jpg',
    )
    expect(within(dialog).getByText('Reason for listing 11')).toBeTruthy()

    fireEvent.keyDown(dialog, { key: 'ArrowRight' })
    expect(screen.getByRole('dialog', { name: 'Lost post 1 of 2, candidate 2 of 2' })).toBeTruthy()
    expect(screen.getByText('Reason for listing 12')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' })
    expect(screen.getByRole('dialog', { name: 'Lost post 2 of 2, candidate 1 of 1' })).toBeTruthy()
    expect(screen.getByText('Reason for listing 21')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowUp' })
    expect(screen.getByText('Reason for listing 11')).toBeTruthy()

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(first)
  })

  it('draws the stand-in for a lost post with no photo and for a photo that does not load', async () => {
    show([pairOf(1, 11, { lost: { photoUrls: [] } })])
    await screen.findByText('1 lost post, 1 candidate shown.')
    const row = document.querySelector('.sheet-row') as HTMLElement
    const lost = row.querySelector('.sheet-row__lost') as HTMLElement
    expect(lost.querySelector('img')).toBeNull()
    expect(within(lost).getByText('No photo')).toBeTruthy()
    expect(within(lost).getByText('blorp hound 1 · teal')).toBeTruthy()

    const tile = within(row).getByRole('button')
    const img = tile.querySelector('img') as HTMLImageElement
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer')
    fireEvent.error(img)
    expect(tile.querySelector('img')).toBeNull()
    expect(within(tile).getByText('Photo did not load')).toBeTruthy()
    expect(within(tile).getByText('zorbulon hound · teal')).toBeTruthy()
  })
})

/**
 * The sheet behind a fake API that answers by method and address, the query included, and records
 * each request with its body.
 */
function showRoutes(path: string, routes: Record<string, (body: unknown) => unknown>) {
  const sent: { route: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${String(input)}`
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    if (route.includes('/api/pairs')) sent.push({ route, body })
    const answer = routes[route]
    if (answer === undefined) return new Response('{"error":{"code":"not-found"}}', { status: 404 })
    return new Response(JSON.stringify(answer(body)), { headers: { 'content-type': 'application/json' } })
  })
  const { hook, searchHook } = memoryLocation({ path })
  render(
    <Router hook={hook} searchHook={searchHook}>
      <Sheet />
    </Router>,
  )
  return sent
}

const verdict = (word: string, note = '') => ({ verdict: word, note, decidedAt: RAN })

describe('judging on the contact sheet (ADR-0012)', () => {
  it('judges with the keyboard alone: the arrows move, one key each gives a verdict, and the screen says which', async () => {
    const sent = showRoutes('/sheet', {
      'GET /api/pairs': () => answer([pairOf(1, 11), pairOf(1, 12), pairOf(1, 13), pairOf(2, 21)]),
      'POST /api/pairs/1/12/verdict': () => verdict('not-it'),
      'POST /api/pairs/1/13/verdict': () => verdict('likely'),
    })
    const [first] = await screen.findAllByRole('button', { name: /Open the pair with/ })
    const keys = document.querySelector('.sheet-keys') as HTMLElement
    expect(keys.textContent).toMatch(/N Not this dog · M Maybe · L Likely · U takes a verdict back/)

    ;(first as HTMLElement).focus()
    fireEvent.keyDown(first as HTMLElement, { key: 'ArrowRight' })
    const second = document.activeElement as HTMLElement
    expect(second.querySelector('img')?.getAttribute('src')).toBe('https://shelter.example.com/photos/12.jpg')

    // "Not this dog": it leaves at once, and the focus goes on to the next candidate.
    fireEvent.keyDown(second, { key: 'n' })
    await screen.findByText('Ruled out: not this dog. It leaves the sheet.')
    expect(sent.at(-1)).toEqual({ route: 'POST /api/pairs/1/12/verdict', body: { verdict: 'not-it', note: '' } })
    expect(rowsOnScreen()[0]).toEqual(['11 Found Strong, another site', '13 Found Strong, another site'])
    const third = document.activeElement as HTMLElement
    expect(third.querySelector('img')?.getAttribute('src')).toBe('https://shelter.example.com/photos/13.jpg')

    fireEvent.keyDown(third, { key: 'L' })
    await screen.findByText('Kept as likely.')
    expect(within(third).getByText('Likely').className).toContain('verdict-tag--likely')
    expect(screen.getByText('1 pair is ruled out by eye.')).toBeTruthy()
  })

  it('gives the open pair a verdict with its note, and leaves the keys to the note field while typing in it', async () => {
    const sent = showRoutes('/sheet', {
      'GET /api/pairs': () => answer([pairOf(1, 11), pairOf(1, 12)]),
      'POST /api/pairs/1/11/verdict': (body) => verdict('maybe', (body as { note: string }).note),
    })
    fireEvent.click((await screen.findAllByRole('button', { name: /Open the pair with/ }))[0] as HTMLElement)
    const dialog = screen.getByRole('dialog', { name: 'Lost post 1 of 1, candidate 1 of 2' })
    const note = within(dialog).getByLabelText(/^Note/)
    fireEvent.change(note, { target: { value: 'Blurry, ears look alike' } })
    fireEvent.keyDown(note, { key: 'ArrowRight' })
    fireEvent.keyDown(note, { key: 'm' })
    expect(screen.getByRole('dialog', { name: 'Lost post 1 of 1, candidate 1 of 2' })).toBeTruthy()
    expect(sent.filter((s) => s.route.startsWith('POST'))).toEqual([])

    fireEvent.keyDown(dialog, { key: 'm' })
    await within(dialog).findByText('Blurry, ears look alike', { selector: '.verdict__note-held' })
    expect(sent.at(-1)?.body).toEqual({ verdict: 'maybe', note: 'Blurry, ears look alike' })
    expect(
      within(dialog)
        .getByRole('button', { name: /^Maybe/ })
        .getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('reaches the second page of lost posts, and the address keeps the page', async () => {
    const page = (at: number, items: ReturnType<typeof pairOf>[]) => ({ ...answer(items), page: { at, of: 2 } })
    const sent = showRoutes('/sheet?page=2', {
      'GET /api/pairs': () => page(1, [pairOf(1, 11)]),
      'GET /api/pairs?page=2': () => page(2, [pairOf(2, 21)]),
    })
    expect(await screen.findByText('Page 2 of 2')).toBeTruthy()
    expect(screen.getByText('blorp hound 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Previous page' }))
    expect(await screen.findByText('Page 1 of 2')).toBeTruthy()
    expect(screen.getByText('blorp hound 1')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe('/sheet?page=2')
    expect(sent.map((s) => s.route)).toEqual(['GET /api/pairs?page=2', 'GET /api/pairs'])
  })
})

describe('the contact sheet by dog held now (#105)', () => {
  /** A made-up stray at the made-up shelter, held `daysHeld` days, paired with these lost posts. */
  const heldRow = (dogId: number, daysHeld: number, lostIds: number[], extra: Record<string, unknown> = {}) => {
    const dog = listing(dogId, { photoUrls: [`https://shelter.example.com/photos/${dogId}.jpg`], ...extra })
    return {
      held: { listing: dog, heldBy: 'its-source', daysHeld },
      pairs: lostIds.map((id) => ({ ...pairOf(id, dogId), listing: dog })),
    }
  }
  const heldAnswer = (rows: ReturnType<typeof heldRow>[]) => ({
    by: 'held',
    rows,
    counts: { held: 5, heldPaired: rows.length, lostPosts: 4, pairs: 3 },
    lastRun: { ranAt: RAN, lostPosts: 4, compared: 160, kept: 3 },
    verdicts: { ruledOut: 0, maybe: 0, likely: 0 },
    page: { at: 1, of: 1 },
  })
  const heads = () =>
    [...document.querySelectorAll('.sheet-row__lost figcaption')].map((c) =>
      [...c.querySelectorAll('.sheet-caption__held, .sheet-caption__urgent')].map((l) => l.textContent),
    )

  it('lays out a row per held dog: its days, its pound, the law and an adopter, with its lost posts beside it', async () => {
    const sent = showRoutes('/sheet?by=held', {
      'GET /api/pairs?by=held': () =>
        heldAnswer([heldRow(51, 2, [1, 2], { adoptable: { since: RAN, pending: true } }), heldRow(52, 6, [3])]),
      'GET /api/pairs': () => answer([pairOf(1, 11)]),
    })
    expect(await screen.findByText('2 dogs held now, 3 lost posts shown.')).toBeTruthy()
    expect(heads()).toEqual([
      ['Held 2 days at zorbulon-shelter', 'An adopter is waiting.'],
      ['Held 6 days at zorbulon-shelter', "The law's shortest hold is five business days."],
    ])
    expect(rowsOnScreen()).toEqual([
      ['1 Lost Strong, another site', '2 Lost Strong, another site'],
      ['3 Lost Strong, another site'],
    ])
    fireEvent.click(screen.getAllByRole('button', { name: /Open the pair with/ })[0] as HTMLElement)
    expect(screen.getByRole('dialog', { name: 'Held dog 1 of 2, lost post 1 of 2' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

    // The choice is kept in the address: by lost post asks for the lost posts' list.
    fireEvent.click(screen.getByRole('radio', { name: 'By lost post' }))
    expect(await screen.findByText('1 lost post, 1 candidate shown.')).toBeTruthy()
    expect(sent.map((s) => s.route)).toEqual(['GET /api/pairs?by=held', 'GET /api/pairs'])
  })

  it('gives a verdict from the held side, and a dog left with no lost post leaves the sheet', async () => {
    const sent = showRoutes('/sheet?by=held', {
      'GET /api/pairs?by=held': () => heldAnswer([heldRow(51, 2, [1]), heldRow(52, 6, [3])]),
      'POST /api/pairs/1/51/verdict': () => verdict('not-it'),
    })
    const [first] = await screen.findAllByRole('button', { name: /Open the pair with/ })
    ;(first as HTMLElement).focus()
    fireEvent.keyDown(first as HTMLElement, { key: 'n' })
    await screen.findByText('Ruled out: not this dog. It leaves the sheet.')
    expect(sent.at(-1)?.route).toBe('POST /api/pairs/1/51/verdict')
    expect(heads()).toEqual([['Held 6 days at zorbulon-shelter', "The law's shortest hold is five business days."]])
    expect(screen.getByText('1 pair is ruled out by eye.')).toBeTruthy()
  })
})
