import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { listing, renderAt } from '../test/render.tsx'

// Made-up posts on example sites: invented towns and words, no real post, person or dog.

const WORDS = 'LOST black lab mix near the river in Quuxville, neutered male. Answers to nothing in particular.'

const read = {
  kind: 'lost',
  species: 'dog',
  traits: { breeds: ['lab mix'], colors: ['black'], size: 'unknown', sex: 'male', age: 'unknown' },
  town: null,
  day: '2026-01-08',
  from: { kind: 'LOST', breeds: 'lab mix', colors: 'black', sex: 'neutered male', day: 'Thursday' },
  unsure: {},
}

const savedPost = (id: number, extra: Record<string, unknown> = {}) =>
  listing(id, {
    sourceId: 'saved-posts',
    sourceKey: `https://board.example.org/lost/${id}`,
    url: `https://board.example.org/lost/${id}`,
    kind: 'lost',
    postedAt: '2026-01-08T12:00:00.000Z',
    lastSeenAt: '2026-01-11T09:00:00.000Z',
    text: WORDS,
    ...extra,
  })

const pairs = (crossSiteOnly = false) => ({
  items: [
    {
      pair: { lostListingId: 9, listingId: 2, score: 0.8, band: 'strong', reasons: ['Colour: black in both'] },
      lost: savedPost(9),
      listing: listing(2),
    },
    ...(crossSiteOnly
      ? []
      : [
          {
            pair: { lostListingId: 9, listingId: 3, score: 0.5, band: 'possible', reasons: ['Breed: lab in both'] },
            lost: savedPost(9),
            listing: savedPost(3, { kind: 'found', url: 'https://www.board.example.org/found/3' }),
          },
        ]),
  ].map((i) => ({ ...i, pair: { ...i.pair, computedAt: '2026-01-11T09:00:00.000Z' } })),
  counts: { lostPosts: 1, others: 3, pairs: 2, pairedLostPosts: 1 },
  lastRun: { ranAt: '2026-01-11T09:00:00.000Z', lostPosts: 1, compared: 3, kept: 2 },
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A fake API that answers by method and path, and records each request with its body. */
function fakeApi(routes: Record<string, (body: unknown) => Response>) {
  const sent: { route: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${String(input)}`
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    sent.push({ route, body })
    const answer = routes[route]
    return answer ? answer(body) : json({ error: { code: 'not-found' } }, 404)
  })
  return sent
}

const savedAnswer = {
  results: [{ outcome: 'saved', id: 9, code: null, fields: [], kind: 'lost', pairs: 2, sameAs: null, matches: [] }],
  counts: { saved: 1, updated: 0, unchanged: 0, refused: 0 },
  searched: true,
}

describe('Add a post', () => {
  it('reads the pasted words into the fields, saves the post and shows it on Lost posts', async () => {
    const sent = fakeApi({
      'POST /api/posts/read': () => json(read),
      'POST /api/posts': () => json(savedAnswer),
      'GET /api/pairs': () => json(pairs()),
      'GET /api/sources': () => json({ items: [], listingCounts: {} }),
    })
    renderAt('/lost-posts/add')
    fireEvent.change(screen.getByLabelText("The post's words"), { target: { value: WORDS } })
    fireEvent.click(screen.getByRole('button', { name: 'Read the words' }))
    expect(await screen.findByText('5 fields were read from the words. Check them, then save.')).toBeTruthy()
    expect((screen.getByLabelText('Breed words') as HTMLInputElement).value).toBe('lab mix')
    expect((screen.getByLabelText('Colours') as HTMLInputElement).value).toBe('black')
    expect(within(screen.getByRole('radiogroup', { name: 'The post is' })).getByLabelText('Lost')).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getAllByText('Read from the post')).toHaveLength(5)

    // The owner corrects the colour: it is theirs now, and sent as they wrote it.
    fireEvent.change(screen.getByLabelText('Colours'), { target: { value: 'black, white' } })
    expect(screen.getAllByText('Read from the post')).toHaveLength(4)
    fireEvent.change(screen.getByLabelText('Link to the post'), {
      target: { value: 'https://board.example.org/lost/9' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save and search' }))

    // A lost post with likely pairs opens on the Lost posts page, lit and in view, with its pairs.
    const here = await screen.findByRole('listitem', { name: 'The lost post you saved, with its pairs' })
    expect(within(here).getByText('Lost post · just saved')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(here))
    const save = sent.find((s) => s.route === 'POST /api/posts')
    expect(save?.body).toEqual({
      posts: [
        {
          link: 'https://board.example.org/lost/9',
          kind: 'lost',
          date: '2026-01-08',
          town: '',
          zip: null,
          place: null,
          breed: 'lab mix',
          color: 'black, white',
          size: 'unknown',
          sex: 'male',
          age: 'unknown',
          marks: null,
          extra: WORDS,
          photoUrl: null,
        },
      ],
    })

    // The saved lost post shows its site, when it was last looked at and its buttons; the pair
    // across two sites is marked, and the one on the same site is not.
    expect(await screen.findAllByText('Dated 2026-01-08 · last looked at 2026-01-11')).toHaveLength(2)
    expect(screen.getAllByText('board.example.org').length).toBeGreaterThan(0)
    expect(screen.getAllByText('shelter.example.com')).toHaveLength(1)
    expect(screen.getAllByText('Two sites')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Mark reunited this lost post' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Mark reunited this saved post' })).toHaveLength(1)
  })

  it('fills the place, the postal code and the marks from the words, and sends them as checked', async () => {
    const sent = fakeApi({
      'POST /api/posts/read': () =>
        json({
          ...read,
          place: '3400 block of Elm St',
          zip: '55408',
          marks: 'white chest, red collar.',
          from: { ...read.from, place: '3400 block of Elm St', zip: '55408', marks: 'white chest, red collar.' },
        }),
      'POST /api/posts': () => json({ ...savedAnswer, results: [{ ...savedAnswer.results[0], pairs: 0 }] }),
    })
    renderAt('/lost-posts/add')
    fireEvent.change(screen.getByLabelText("The post's words"), { target: { value: WORDS } })
    fireEvent.click(screen.getByRole('button', { name: 'Read the words' }))
    expect(await screen.findByText('8 fields were read from the words. Check them, then save.')).toBeTruthy()
    const place = screen.getByLabelText(/Street or landmark/) as HTMLInputElement
    const zip = screen.getByLabelText(/Postal code/) as HTMLInputElement
    const marks = screen.getByLabelText(/Distinguishing marks/) as HTMLTextAreaElement
    expect([place.value, zip.value, marks.value]).toEqual(['3400 block of Elm St', '55408', 'white chest, red collar.'])
    expect(screen.getAllByText('Read from the post')).toHaveLength(8)
    expect(place.getAttribute('aria-describedby')).toBe('post-place-read')

    // The owner adds to the marks: it is theirs now.
    fireEvent.change(marks, { target: { value: 'white chest, red collar, one torn ear.' } })
    expect(screen.getAllByText('Read from the post')).toHaveLength(7)
    fireEvent.change(screen.getByLabelText('Link to the post'), {
      target: { value: 'https://board.example.org/lost/9' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save and search' }))
    await waitFor(() => expect(sent.some((s) => s.route === 'POST /api/posts')).toBe(true))
    const save = sent.find((s) => s.route === 'POST /api/posts')?.body as { posts: Record<string, unknown>[] }
    expect(save.posts[0]).toMatchObject({
      place: '3400 block of Elm St',
      zip: '55408',
      marks: 'white chest, red collar, one torn ear.',
    })
  })

  it('says what a found post matched when it is saved', async () => {
    fakeApi({
      'POST /api/posts': () =>
        json({
          ...savedAnswer,
          results: [
            {
              ...savedAnswer.results[0],
              kind: 'found',
              pairs: 0,
              matches: [
                { dogId: 4, band: 'possible', setAside: false },
                { dogId: 5, band: 'weak', setAside: false },
              ],
            },
          ],
        }),
      'GET /api/dogs': () => json({ items: [] }),
    })
    renderAt('/lost-posts/add')
    fireEvent.change(screen.getByLabelText("The post's words"), { target: { value: 'Found a teal dog by the quux.' } })
    fireEvent.change(screen.getByLabelText('Link to the post'), { target: { value: 'https://board.example.org/f/4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and search' }))
    expect(await screen.findByRole('heading', { name: 'The post is saved' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Dog 4' }).getAttribute('href')).toBe('/dogs/4')
    expect(screen.queryByRole('link', { name: 'Dog 5' })).toBeNull()
  })

  it('asks for a link and words before it sends anything', async () => {
    const sent = fakeApi({})
    renderAt('/lost-posts/add')
    fireEvent.click(screen.getByRole('button', { name: 'Save and search' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText("Paste the post's link: it is how the post is kept.")).toBeTruthy()
    expect(within(alert).getByText("Paste the post's words, or fill in what it says.")).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Link to the post'), { target: { value: 'board.example.org/lost/9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and search' }))
    expect(
      within(await screen.findByRole('alert')).getByText('The link must be a web address that starts with https://.'),
    ).toBeTruthy()
    // Only the check whether the photo model is set up, which opens the screen.
    expect(sent.filter((s) => s.route !== 'GET /api/photo-prints')).toEqual([])
  })

  it('says so when the post could not be saved, and keeps what was typed', async () => {
    fakeApi({ 'POST /api/posts': () => json({ error: { code: 'internal' } }, 500) })
    renderAt('/lost-posts/add')
    fireEvent.change(screen.getByLabelText("The post's words"), { target: { value: WORDS } })
    fireEvent.change(screen.getByLabelText('Link to the post'), {
      target: { value: 'https://board.example.org/lost/9' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save and search' }))
    expect(
      await screen.findByText('The post could not be saved. Check that Jill and Seek is running, then save again.'),
    ).toBeTruthy()
    expect((screen.getByLabelText("The post's words") as HTMLTextAreaElement).value).toBe(WORDS)
  })
})

describe('a saved post on the Lost posts page', () => {
  it('can be marked reunited or deleted, and the switch shows only the pairs across two sites', async () => {
    let held = pairs()
    const sent = fakeApi({
      'GET /api/pairs': () => json(held),
      'GET /api/pairs?crossSite=true': () => json(pairs(true)),
      'GET /api/sources': () => json({ items: [], listingCounts: {} }),
      'POST /api/posts/3/reunited': () => {
        held = pairs(true)
        return json(savedPost(3, { kind: 'found', reunitedAt: '2026-01-11T10:00:00.000Z' }))
      },
      'DELETE /api/posts/9': () => {
        held = { ...pairs(), items: [], counts: { lostPosts: 0, others: 3, pairs: 0, pairedLostPosts: 0 } }
        return new Response(null, { status: 204 })
      },
    })
    renderAt('/lost-posts')
    await screen.findByText('Pairs by lost post')
    fireEvent.click(await screen.findByRole('button', { name: 'Mark reunited this saved post' }))
    expect(
      await screen.findByText('Marked reunited. The post is off every search, and its pairs are gone.'),
    ).toBeTruthy()
    expect(sent.map((s) => s.route)).toContain('POST /api/posts/3/reunited')

    fireEvent.click(screen.getByRole('switch', { name: 'Only pairs across two sites' }))
    expect(await screen.findByText('Only the pairs across two sites show: 1 pair under 1 lost post.')).toBeTruthy()

    // Delete asks once more, and says what goes with it.
    fireEvent.click(screen.getByRole('button', { name: 'Delete this lost post' }))
    expect(screen.getByText('Delete it, with its pairs?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete this lost post' }))
    await waitFor(() => expect(sent.map((s) => s.route)).toContain('DELETE /api/posts/9'))
    expect(await screen.findByText('The saved post is deleted, with its pairs.')).toBeTruthy()
  })
})
