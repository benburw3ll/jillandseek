// The pure parts of `pnpm posts:save` and `pnpm posts:pairs` (ADR-0009, ADR-0010): reading a look's
// file into batches, and the words each command prints. Neither prints a post's own words: the save
// prints counts and refusal codes, and the pairs print links, kinds, places, days, bands, the
// matcher's reasons and the verdicts with their notes, to the owner's own terminal only.
import { HELD_ORDER_WORDS, mayHaveLeft, shortestHoldLine } from '../../packages/core/src/held.ts'
import { onTwoSites } from '../../packages/core/src/site.ts'

/** The most posts, and about the most bytes, one request carries: the API takes 100 posts and 1 MB. */
export const MAX_BATCH_POSTS = 100
export const MAX_BATCH_BYTES = 900_000

/**
 * A look's file, one JSON object per line, as the posts to send and the lines that can't be sent.
 * Blank lines are skipped. Each post keeps its line number, so a refusal can name it.
 */
export function readLook(text) {
  const posts = []
  const bad = []
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = index + 1
    if (raw.trim() === '') continue
    let post
    try {
      post = JSON.parse(raw)
    } catch {
      bad.push({ line, code: 'bad-json' })
      continue
    }
    if (post === null || typeof post !== 'object' || Array.isArray(post)) bad.push({ line, code: 'not-an-object' })
    else posts.push({ line, post })
  }
  return { posts, bad }
}

/**
 * The posts in batches of at most `MAX_BATCH_POSTS` posts and about `MAX_BATCH_BYTES` bytes, in
 * order, except that a post naming an older record (`sameAs`) goes after the rest: the app links
 * it whatever the order, and this way the report can say it did.
 */
export function batchesOf(posts, maxPosts = MAX_BATCH_POSTS, maxBytes = MAX_BATCH_BYTES) {
  const batches = []
  let current = []
  let bytes = 0
  const names = (p) => typeof p.post.sameAs === 'string' && p.post.sameAs.trim() !== ''
  for (const p of [...posts.filter((p) => !names(p)), ...posts.filter(names)]) {
    const size = Buffer.byteLength(JSON.stringify(p.post))
    if (current.length > 0 && (current.length >= maxPosts || bytes + size > maxBytes)) {
      batches.push(current)
      current = []
      bytes = 0
    }
    current.push(p)
    bytes += size
  }
  if (current.length > 0) batches.push(current)
  return batches
}

/**
 * What a save did, as lines to print: counts, then each refusal by line number and code, with the
 * shape each refused field should take. Never a post's words.
 */
export function saveReport({ lines, results, bad }) {
  const counts = { saved: 0, updated: 0, merged: 0, unchanged: 0, refused: bad.length }
  const refusals = bad.map((b) => `  line ${b.line}: ${b.code}`)
  let linked = 0
  let notFound = 0
  let pairs = 0
  for (const { line, result } of results) {
    counts[result.outcome]++
    if (result.outcome === 'refused') {
      const wanted = result.wanted ?? {}
      const said = (result.fields ?? []).map((f) => (wanted[f] ? `${f}: ${wanted[f]}` : f))
      const fields = said.length > 0 ? ` (${said.join('; ')})` : ''
      refusals.push(`  line ${line}: ${result.code}${fields}`)
    }
    if (result.sameAs === 'linked') linked++
    if (result.sameAs === 'not-found') notFound++
    pairs += result.pairs ?? 0
  }
  refusals.sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]))
  return [
    `posts:save: ${lines} posts read`,
    `saved ${counts.saved}, updated ${counts.updated}, merged ${counts.merged}, unchanged ${counts.unchanged}, refused ${counts.refused}`,
    ...(counts.merged > 0 ? ['merged: a list the app reads holds the link, so the post went into that listing'] : []),
    ...(refusals.length > 0 ? ['refused:', ...refusals] : []),
    ...(linked + notFound > 0
      ? [`sameAs: ${linked} linked, ${notFound} not held yet (linked once the older record is saved or read)`]
      : []),
    `likely pairs of the lost posts in this file: ${pairs}`,
  ]
}

const KIND = {
  lost: 'lost',
  found: 'found',
  'shelter-stray': 'shelter stray',
  sighting: 'sighting',
  unknown: 'unknown kind',
}

/** Where and when a listing says, in a few words: its kind, its place and its day. */
function facts(l) {
  const place = [l.placeText, l.town, l.county && `${l.county} County`].filter(Boolean).join(', ') || 'no place'
  const day = l.postedAt ? l.postedAt.slice(0, 10) : 'no date'
  const reunited = l.reunitedAt ? ', reunited' : ''
  return `${KIND[l.kind] ?? l.kind} · ${place} · ${day}${l.goneAt ? `, gone since ${l.goneAt.slice(0, 10)}` : ''}${reunited}`
}

/** Where a pair comes for a look: the ones nobody has compared first, then likely, maybe, ruled out. */
const LOOK_ORDER = { likely: 1, maybe: 2, 'not-it': 3 }
const lookRank = (item) => (item.verdict ? (LOOK_ORDER[item.verdict.verdict] ?? 0) : 0)

/**
 * The app's likely pairs as lines to print, the ones nobody has compared first, then by verdict
 * (ADR-0012), best first within each: both links, both kinds, places and days, the band, the
 * reasons, and any verdict with its note. `crossSite` says the list holds only pairs across two
 * sites, and `all` that it holds the ruled-out ones too.
 */
export function pairsReport(list, { crossSite = false, all = false } = {}) {
  const items = [...list.items].sort((a, b) => lookRank(a) - lookRank(b) || b.pair.score - a.pair.score)
  const run = list.lastRun ? `last searched ${list.lastRun.ranAt}` : 'not searched yet'
  const judged = items.some((i) => i.verdict)
  const ruledOut = list.verdicts?.ruledOut ?? 0
  const head = [
    `${list.counts.lostPosts} lost posts searched against ${list.counts.others} listings, ${run}.`,
    `${items.length} likely pairs${crossSite ? ' across two sites' : ''}, ${judged ? 'the ones not compared yet first, then likely, maybe and ruled out, each best first' : 'best first'}.`,
    ...(ruledOut > 0
      ? [`${ruledOut} ruled out by eye ${all ? 'are among them' : 'are left out: --all shows them'}.`]
      : []),
  ]
  const body = items.flatMap(({ pair, lost, listing, verdict }, i) => {
    const two = onTwoSites(lost.url, listing.url) ? ' · two sites' : ''
    return [
      '',
      `${i + 1}. ${pair.band}${two}`,
      `   lost:  ${lost.url}`,
      `          ${facts(lost)}`,
      `   other: ${listing.url}`,
      `          ${facts(listing)}`,
      ...pair.reasons.map((r) => `   - ${r}`),
      ...(verdict ? [`   verdict: ${verdict.verdict}${verdict.note ? ` · ${verdict.note}` : ''}`] : []),
    ]
  })
  return [...head, ...body]
}

const KEEPER = {
  'its-source': 'its own list',
  pound: 'a pound',
  shelter: 'a shelter',
  police: 'the police',
  vet: 'a vet',
}

/**
 * How long a held dog has been held and by whom (#105), never how long it has left: for a found
 * post that may have left, how long ago it was posted instead.
 */
function heldFacts(held) {
  const { heldBy, daysHeld, listing } = held
  const days = mayHaveLeft(held)
    ? `posted ${daysHeld} days ago, so it may have left`
    : `held ${daysHeld === null ? 'since a day not given' : daysHeld === 1 ? '1 day' : `${daysHeld} days`}`
  const adopter = listing.adoptable
    ? listing.adoptable.pending
      ? ' · an adopter is waiting'
      : ' · on the adoptable list'
    : ''
  return `${days} · by ${KEEPER[heldBy] ?? heldBy}${adopter}`
}

/**
 * The pairs by held dog (#105) as lines to print, in the order of the held sheet (`HELD_ORDER_WORDS`),
 * and under each the lost posts that might
 * be it by verdict, likely, maybe, then the ones nobody compared, best first within each. Each dog
 * says how long it has been held and by whom, and the law's shortest hold once the days reach it.
 * `all` says the list holds the ruled-out pairs too.
 */
export function heldReport(list, { all = false } = {}) {
  const run = list.lastRun ? `last searched ${list.lastRun.ranAt}` : 'not searched yet'
  const ruledOut = list.verdicts?.ruledOut ?? 0
  const head = [
    `${list.counts.held} dogs held now, ${list.counts.heldPaired} with a likely lost post, of ${list.counts.lostPosts} lost posts searched, ${run}.`,
    `${HELD_ORDER_WORDS} Under each, likely, maybe, then the ones not compared, best first.`,
    ...(ruledOut > 0
      ? [`${ruledOut} ruled out by eye ${all ? 'are among them' : 'are left out: --all shows them'}.`]
      : []),
  ]
  const body = list.rows.flatMap(({ held, pairs }, i) => {
    const hold = shortestHoldLine(held)
    return [
      '',
      `${i + 1}. held: ${held.listing.url}`,
      `   ${facts(held.listing)}`,
      `   ${heldFacts(held)}`,
      ...(hold === null ? [] : [`   ${hold}`]),
      ...pairs.flatMap(({ pair, lost, verdict }) => [
        `   - ${pair.band}${onTwoSites(lost.url, held.listing.url) ? ' · two sites' : ''}: ${lost.url}`,
        `     ${facts(lost)}`,
        ...pair.reasons.map((r) => `     - ${r}`),
        ...(verdict ? [`     verdict: ${verdict.verdict}${verdict.note ? ` · ${verdict.note}` : ''}`] : []),
      ]),
    ]
  })
  return [...head, ...body]
}

/** The app's address: 127.0.0.1 on JILL_PORT (5200 unless set), as `pnpm start` and `pnpm dev` serve it. */
export function appOrigin(env) {
  const port = Number(env.JILL_PORT ?? 5200)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('JILL_PORT is not a port')
  return `http://127.0.0.1:${port}`
}
