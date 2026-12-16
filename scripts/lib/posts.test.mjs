import { describe, expect, it } from 'vitest'
import { batchesOf, heldReport, pairsReport, readLook, saveReport } from './posts.mjs'

// A made-up look's file and made-up pairs, with links on example domains.

describe('posts:save', () => {
  it('reads one post per line, skips blank lines and names a bad line by its number', () => {
    const { posts, bad } = readLook(
      '{"link":"https://a.example/1"}\n\n not json\n[1]\r\n{"link":"https://a.example/2"}\n',
    )
    expect(posts).toEqual([
      { line: 1, post: { link: 'https://a.example/1' } },
      { line: 5, post: { link: 'https://a.example/2' } },
    ])
    expect(bad).toEqual([
      { line: 3, code: 'bad-json' },
      { line: 4, code: 'not-an-object' },
    ])
  })

  it('sends at most 100 posts in one request', () => {
    const posts = Array.from({ length: 250 }, (_, i) => ({ line: i + 1, post: { link: `https://a.example/${i}` } }))
    expect(batchesOf(posts).map((b) => b.length)).toEqual([100, 100, 50])
    expect(batchesOf(posts.slice(0, 3), 100, 40).map((b) => b.length)).toEqual([1, 1, 1])
    // A post that names an older record goes after the rest, so the older one is held first.
    const named = [{ line: 1, post: { link: 'https://a.example/1', sameAs: 'k-2' } }, ...posts.slice(1, 3)]
    expect(batchesOf(named)[0]?.map((p) => p.line)).toEqual([2, 3, 1])
  })

  it('prints counts and codes, never a post’s words', () => {
    const lines = saveReport({
      lines: 3,
      bad: [{ line: 3, code: 'bad-json' }],
      results: [
        { line: 1, result: { outcome: 'saved', code: null, fields: [], pairs: 2, sameAs: null } },
        {
          line: 2,
          result: {
            outcome: 'refused',
            code: 'invalid',
            fields: ['date', 'kind'],
            wanted: { date: 'a day as YYYY-MM-DD, empty for none, or null' },
            pairs: 0,
            sameAs: null,
          },
        },
      ],
    })
    expect(lines).toEqual([
      'posts:save: 3 posts read',
      'saved 1, updated 0, merged 0, unchanged 0, refused 2',
      'refused:',
      '  line 2: invalid (date: a day as YYYY-MM-DD, empty for none, or null; kind)',
      '  line 3: bad-json',
      'likely pairs of the lost posts in this file: 2',
    ])
  })
})

describe('posts:pairs', () => {
  const listing = (id, url, kind, score) => ({
    id,
    url,
    kind,
    town: 'Example Town',
    placeText: null,
    county: null,
    postedAt: '2026-12-14T12:00:00.000Z',
    goneAt: null,
    score,
  })
  it('prints the pairs best first, with both links, places, days, the band and the reasons', () => {
    const lost = listing(1, 'https://board.example.org/lost/1', 'lost')
    const lines = pairsReport({
      counts: { lostPosts: 1, others: 2, pairs: 2, pairedLostPosts: 1 },
      lastRun: { ranAt: '2026-12-16T18:00:00.000Z', lostPosts: 1, compared: 2, kept: 2 },
      items: [
        {
          pair: { score: 0.6, band: 'possible', reasons: ['Breed: lab, the same'] },
          lost,
          listing: listing(2, 'https://www.board.example.org/found/2', 'found'),
        },
        {
          pair: { score: 0.8, band: 'strong', reasons: ['Colour: black, the same'] },
          lost,
          listing: listing(3, 'https://strays.example.com/3', 'shelter-stray'),
        },
      ],
    })
    expect(lines.slice(0, 2)).toEqual([
      '1 lost posts searched against 2 listings, last searched 2026-12-16T18:00:00.000Z.',
      '2 likely pairs, best first.',
    ])
    expect(lines).toContain('1. strong · two sites')
    expect(lines).toContain('2. possible')
    expect(lines).toContain('   other: https://strays.example.com/3')
    expect(lines).toContain('          shelter stray · Example Town · 2026-12-14')
    expect(lines.indexOf('1. strong · two sites')).toBeLessThan(lines.indexOf('2. possible'))
  })
  it('puts the pairs nobody has compared first, then by verdict, and says how many are left out', () => {
    const lost = listing(1, 'https://board.example.org/lost/1', 'lost')
    const item = (id, score, verdict) => ({
      pair: { score, band: 'strong', reasons: [] },
      lost,
      listing: listing(id, `https://strays.example.com/${id}`, 'shelter-stray'),
      verdict: verdict && {
        verdict,
        note: verdict === 'likely' ? 'The same notch' : '',
        decidedAt: '2026-12-16T18:00:00.000Z',
      },
    })
    const lines = pairsReport(
      {
        counts: { lostPosts: 1, others: 3, pairs: 3, pairedLostPosts: 1 },
        lastRun: null,
        verdicts: { ruledOut: 4, maybe: 1, likely: 1 },
        items: [item(2, 0.9, 'likely'), item(3, 0.8, 'maybe'), item(4, 0.5, null)],
      },
      {},
    )
    expect(lines[2]).toBe('4 ruled out by eye are left out: --all shows them.')
    const others = lines.filter((l) => l.startsWith('   other: ')).map((l) => l.slice(-1))
    expect(others).toEqual(['4', '2', '3'])
    expect(lines).toContain('   verdict: likely · The same notch')
    expect(lines).toContain('   verdict: maybe')
  })
})

describe('posts:pairs --held (#105)', () => {
  it("prints each held dog in the answer's order, its days and keeper, the law from five days, then its lost posts", () => {
    const dog = (id, extra = {}) => ({
      id,
      url: `https://strays.example.com/${id}`,
      kind: 'shelter-stray',
      town: 'Example Town',
      placeText: null,
      county: null,
      postedAt: '2026-12-10T12:00:00.000Z',
      goneAt: null,
      ...extra,
    })
    const lost = { ...dog(9), url: 'https://board.example.org/lost/9', kind: 'lost' }
    const pair = (verdict) => ({
      pair: { score: 0.8, band: 'strong', reasons: ['Colour: black, the same'] },
      lost,
      verdict: verdict && { verdict, note: '', decidedAt: '2026-12-16T18:00:00.000Z' },
    })
    const lines = heldReport({
      counts: { held: 4, heldPaired: 2, lostPosts: 3, pairs: 2 },
      lastRun: null,
      verdicts: { ruledOut: 1, maybe: 0, likely: 1 },
      rows: [
        {
          held: {
            listing: dog(1, { adoptable: { since: '2026-12-15T12:00:00.000Z', pending: true } }),
            heldBy: 'its-source',
            daysHeld: 2,
          },
          pairs: [pair('likely')],
        },
        { held: { listing: dog(2), heldBy: 'pound', daysHeld: 6 }, pairs: [pair(null)] },
        { held: { listing: dog(3), heldBy: 'vet', daysHeld: 40 }, pairs: [pair(null)] },
      ],
    })
    expect(lines[0]).toBe('4 dogs held now, 2 with a likely lost post, of 3 lost posts searched, not searched yet.')
    expect(lines[2]).toBe('1 ruled out by eye are left out: --all shows them.')
    expect(lines.filter((l) => /^\d+\. held: /.test(l))).toEqual([
      '1. held: https://strays.example.com/1',
      '2. held: https://strays.example.com/2',
      '3. held: https://strays.example.com/3',
    ])
    expect(lines[1]).toMatch(/^A dog with a pair called likely or maybe comes first/)
    expect(lines).toContain('   posted 40 days ago, so it may have left · by a vet')
    expect(lines).toContain('   held 2 days · by its own list · an adopter is waiting')
    expect(lines).toContain('   held 6 days · by a pound')
    expect(lines.filter((l) => l.includes('shortest hold'))).toEqual([
      "   The law's shortest hold is five business days.",
    ])
    expect(lines).toContain('   - strong · two sites: https://board.example.org/lost/9')
    expect(lines).toContain('     verdict: likely')
  })
})
