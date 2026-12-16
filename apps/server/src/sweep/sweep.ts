import { emptySweepCounts, ListingCandidate, type SweepError } from '@jillandseek/core'
import {
  type Collector,
  type Fetcher,
  FetchFailed,
  MAX_DETAIL_PAGES,
  MIN_INTERVAL_MINUTES,
  type SharedFetcher,
  SourceBlocked,
} from '@jillandseek/sources'
import type { Repository } from '../db/repository.ts'
import type { PhotoPrints } from '../photo-prints/service.ts'
import { blockHost, PASSING_FAILURE } from './block.ts'
import { readListingPhotos } from './photos.ts'

// The sweep (ADR-0002, ADR-0005): one run of the collectors over the automatic sources that are
// due. It records each read's start before it fetches, so a crash still counts the read; it
// stores what a read found in one transaction; and it writes a sweeps row with counts and error
// codes. Logs hold source ids, counts and timings only.

/** After this many failed detail pages in one read, the rest wait for the next read. */
const MAX_DETAIL_FAILURES = 3

export type SweepDeps = {
  repo: Repository
  collectors: readonly Collector[]
  fetcher: SharedFetcher
  /** The clock. Every "now" comes from here, so tests can fix it. */
  now: () => Date
  log: (line: string) => void
  /** Photo prints (ADR-0011). Without it, or without the model, no photo is read. */
  prints?: PhotoPrints
}

const MINUTE_MS = 60_000

/**
 * A dog's own page read this long ago or more is read again while its list still shows the dog
 * (#109): a pound puts a hurried intake note right later, and the corrected words are the ones a
 * search should rank on.
 */
export const DETAIL_REREAD_MS = 24 * 60 * MINUTE_MS

/** The collectors whose source is automatic, active, names them, and was last read long enough ago. */
export function dueCollectors(deps: Pick<SweepDeps, 'repo' | 'collectors' | 'now'>): Collector[] {
  const now = deps.now().getTime()
  const sources = new Map(deps.repo.listSources().map((s) => [s.id, s]))
  return deps.collectors.filter((c) => {
    const s = sources.get(c.sourceId)
    if (s === undefined || s.access !== 'automatic' || s.status !== 'active' || s.collector !== c.id) return false
    if (s.lastReadAt === null) return true
    const interval = Math.max(MIN_INTERVAL_MINUTES, c.minIntervalMinutes) * MINUTE_MS
    return now - Date.parse(s.lastReadAt) >= interval
  })
}

/**
 * Runs one sweep and returns its id, or null when no source was due: a tick with nothing due
 * writes no sweeps row and starts no matching or pairing. After a sweep that read at least one
 * source, every missing dog is matched again (#19), then every lost post is paired (ADR-0008).
 */
export async function runSweep(deps: SweepDeps): Promise<number | null> {
  const started = deps.now()
  const due = dueCollectors(deps)
  if (due.length === 0) return null
  const id = deps.repo.startSweep(started.toISOString())
  const counts = { ...emptySweepCounts(), sourcesDue: due.length }
  const errors: SweepError[] = []
  try {
    for (const collector of due) {
      const sourceId = collector.sourceId
      const source = deps.repo.getSource(sourceId)
      // Not active any more: a source read earlier in this sweep was blocked by the same site.
      if (source === null || source.status !== 'active') continue
      deps.repo.markRead(sourceId, deps.now().toISOString())
      const t0 = Date.now()
      try {
        const fetcher = deps.fetcher.forSource(source.url)
        const pages = await collector.fetchPages(fetcher)
        const readAt = deps.now().toISOString()
        const listed: ListingCandidate[] = []
        let invalid = 0
        for (const page of pages) {
          for (const raw of collector.parse(page, readAt)) {
            const parsed = ListingCandidate.safeParse({ ...raw, sourceId })
            if (parsed.success) listed.push(parsed.data)
            else invalid++
          }
        }
        // A read with listings that failed the schema isn't trusted as full: nothing is marked gone.
        // Only the list pages say so: a detail page never makes a read "not full".
        const full = invalid === 0 && (collector.isFullRead?.(pages) ?? true)
        // A list that says it holds nothing is believed; a read that merely found nothing is not.
        const empty = full && listed.length === 0 && (collector.saysEmpty?.(pages) ?? false)
        const details = await readDetails(
          collector,
          fetcher,
          listed,
          () => deps.repo.detailReadTimes(sourceId),
          deps.now().getTime(),
        )
        const candidates = listed.map((c) => withDetail(c, details.colors.get(c.sourceKey)))
        const r = deps.repo.recordRead(sourceId, candidates, full, deps.now().toISOString(), {
          saysEmpty: empty,
          detailsRead: details.read,
          ...(collector.sameAnimalsAs !== undefined && { sameAnimalsAs: collector.sameAnimalsAs }),
          ...(collector.adoptableList === true && { adoptableList: true }),
        })
        counts.sourcesRead++
        counts.listingsSeen += r.seen
        counts.listingsNew += r.new
        counts.listingsUpdated += r.updated
        counts.listingsGone += r.gone
        if (invalid > 0) errors.push({ sourceId, code: 'invalid-listing' })
        deps.log(
          `sweep: source=${sourceId} seen=${r.seen} new=${r.new} updated=${r.updated} gone=${r.gone} invalid=${invalid} full=${full} details=${details.read.length} detailsFailed=${details.failed} ms=${Date.now() - t0}`,
        )
      } catch (error) {
        const code = errorCode(error)
        errors.push({ sourceId, code })
        deps.log(`sweep: source=${sourceId} failed code=${code} ms=${Date.now() - t0}`)
        // A site's "no" is the whole site's (ADR-0002): every source read from that host stops
        // with this one, and each waits for the owner to clear it.
        if (error instanceof SourceBlocked)
          blockHost(deps.repo, source, error.reason, deps.now().toISOString(), deps.log)
      }
    }
  } finally {
    deps.repo.finishSweep(id, deps.now().toISOString(), counts, errors)
    deps.log(
      `sweep: id=${id} due=${counts.sourcesDue} read=${counts.sourcesRead} new=${counts.listingsNew} gone=${counts.listingsGone} errors=${errors.length}`,
    )
  }
  // The listings are stored before matching starts, so a failed matching run loses nothing: the
  // last good matches stay, and the next sweep or a dog's save runs it again. Pairing runs after
  // it, on its own: a failed pairing keeps the last pairs and never touches the dogs' matches.
  if (counts.sourcesRead > 0) {
    const t0 = Date.now()
    try {
      const r = deps.repo.matchMissingDogs(deps.now().toISOString())
      deps.log(`sweep: id=${id} matched dogs=${r.dogs} failed=${r.failed} ms=${Date.now() - t0}`)
    } catch {
      deps.log(`sweep: id=${id} matching failed code=match-error`)
    }
    const t1 = Date.now()
    try {
      const p = deps.repo.pairLostListings(deps.now().toISOString())
      deps.log(
        `sweep: id=${id} paired lost=${p.lostPosts} compared=${p.compared} kept=${p.kept} failed=${p.failed} ms=${Date.now() - t1}`,
      )
    } catch {
      deps.log(`sweep: id=${id} pairing failed code=pair-error`)
    }
    // Last, the listings' first photos for their prints (ADR-0011): at most 20, and a failure
    // here never touches what the sweep stored, matched or paired.
    if (deps.prints !== undefined) {
      const t2 = Date.now()
      try {
        const r = await readListingPhotos({ ...deps, prints: deps.prints })
        if (r !== null) {
          deps.log(
            `sweep: id=${id} photos read=${r.read} made=${r.made} repeat=${r.repeat} standIn=${r.standIn} other=${r.other} failed=${r.failed} blocked=${r.blocked} ms=${Date.now() - t2}`,
          )
        }
      } catch {
        deps.log(`sweep: id=${id} photos failed code=photo-error`)
      }
    }
  }
  return id
}

type DetailsRead = { read: string[]; failed: number; colors: Map<string, string[]> }

/**
 * Reads the listings' own pages, for a collector whose list cards leave something out (#33), after
 * its list pages and through the same fetcher, which spaces them as it spaces every request. Only
 * the listings this read saw are asked for, so a dog gone from its list is never read again, and
 * one whose card already gave a colour is not asked for. A page never read comes first, then one
 * read DETAIL_REREAD_MS ago or more (`lastRead`), the oldest first (#109); a page read since waits.
 * At most MAX_DETAIL_PAGES are asked for in one read and the rest wait for the next. A page that
 * failed in a way a later try can get past (the network, a 5xx) keeps its place for the next read;
 * one that failed for good (a 404, say) counts as read. After MAX_DETAIL_FAILURES in one read the
 * rest wait too. A block throws: the read stops, stores nothing, and the source is blocked, as for
 * a list page.
 */
async function readDetails(
  collector: Collector,
  fetcher: Fetcher,
  listed: readonly ListingCandidate[],
  lastRead: () => ReadonlyMap<string, string>,
  now: number,
): Promise<DetailsRead> {
  const result: DetailsRead = { read: [], failed: 0, colors: new Map() }
  if (collector.readDetail === undefined) return result
  const readAt = lastRead()
  const unread: [string, ListingCandidate][] = []
  const stale: { key: string; listing: ListingCandidate; at: number }[] = []
  const placed = new Set<string>()
  for (const l of listed) {
    if (l.traits.colors.length > 0 || placed.has(l.sourceKey)) continue
    placed.add(l.sourceKey)
    const at = readAt.get(l.sourceKey)
    if (at === undefined) unread.push([l.sourceKey, l])
    else if (now - Date.parse(at) >= DETAIL_REREAD_MS) stale.push({ key: l.sourceKey, listing: l, at: Date.parse(at) })
  }
  // A stable sort: pages read at the same moment keep the list's order.
  stale.sort((a, b) => a.at - b.at)
  const todo = [...unread, ...stale.map((s): [string, ListingCandidate] => [s.key, s.listing])]
  let asked = 0
  for (const [key, listing] of todo) {
    if (asked >= MAX_DETAIL_PAGES || result.failed >= MAX_DETAIL_FAILURES) break
    try {
      const detail = await collector.readDetail(fetcher, listing)
      if (detail === null) continue
      asked++
      result.read.push(key)
      if (detail.colors.length > 0) result.colors.set(key, detail.colors)
    } catch (error) {
      if (!(error instanceof FetchFailed)) throw error
      asked++
      result.failed++
      // A page that will never read (gone, a refused redirect, too large) counts as read, with
      // nothing found: asked for again on every read, three of them would stop every later dog's.
      if (!PASSING_FAILURE.test(error.code)) result.read.push(key)
    }
  }
  return result
}

/** A listing with the colour words its own page gave, or as it was when they don't pass the schema. */
function withDetail(listing: ListingCandidate, colors: string[] | undefined): ListingCandidate {
  if (colors === undefined) return listing
  const parsed = ListingCandidate.safeParse({ ...listing, traits: { ...listing.traits, colors } })
  return parsed.success ? parsed.data : listing
}

function errorCode(error: unknown): string {
  if (error instanceof SourceBlocked) return `blocked-${error.reason}`
  if (error instanceof FetchFailed) return error.code
  return 'collector-error'
}

export type SweepSchedule = { stop(): void; running(): boolean }

/**
 * Runs a sweep now and every `everyMs`, never two at once. The tick (5 minutes) is shorter than
 * the 30-minute floor on purpose: `dueCollectors` is the only gate, so a read that started a few
 * milliseconds late is not pushed back a whole extra tick.
 */
export function scheduleSweeps(deps: SweepDeps, everyMs = 5 * MINUTE_MS): SweepSchedule {
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      await runSweep(deps)
    } catch {
      deps.log('sweep: failed code=sweep-error')
    } finally {
      busy = false
    }
  }
  void tick()
  const timer = setInterval(() => void tick(), everyMs)
  timer.unref()
  return { stop: () => clearInterval(timer), running: () => busy }
}
