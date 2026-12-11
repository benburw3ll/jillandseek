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
}

const MINUTE_MS = 60_000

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
        const details = await readDetails(collector, fetcher, listed, () => deps.repo.detailReadKeys(sourceId))
        const candidates = listed.map((c) => withDetail(c, details.colors.get(c.sourceKey)))
        const r = deps.repo.recordRead(sourceId, candidates, full, deps.now().toISOString(), {
          saysEmpty: empty,
          detailsRead: details.read,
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
        if (error instanceof SourceBlocked) {
          // A site's "no" is the whole site's (ADR-0002): every source read from that host stops
          // with this one, and each waits for the owner to clear it.
          const at = deps.now().toISOString()
          deps.repo.blockSource(sourceId, error.reason, at)
          for (const other of deps.repo.listSources()) {
            if (other.id === sourceId || other.access !== 'automatic' || other.status !== 'active') continue
            if (hostOf(other.url) !== hostOf(source.url)) continue
            deps.repo.blockSource(other.id, error.reason, at)
            deps.log(`sweep: source=${other.id} blocked with=${sourceId}`)
          }
        }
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
  }
  return id
}

type DetailsRead = { read: string[]; failed: number; colors: Map<string, string[]> }

/**
 * Reads the listings' own pages, for a collector whose list cards leave something out (#33), after
 * its list pages and through the same fetcher, which spaces them as it spaces every request. Each
 * listing's page is read once, ever: one whose page was read before (`readBefore`), or whose card
 * already gave a colour, is not asked for. At most MAX_DETAIL_PAGES are asked for in one read and
 * the rest wait for the next. A page that failed in a way a later try can get past (the network,
 * a 5xx) is asked for again on a later read; one that failed for good (a 404, say) counts as read.
 * After MAX_DETAIL_FAILURES in one read the rest wait too. A block throws: the read stops, stores nothing, and the
 * source is blocked, as for a list page.
 */
async function readDetails(
  collector: Collector,
  fetcher: Fetcher,
  listed: readonly ListingCandidate[],
  readBefore: () => ReadonlySet<string>,
): Promise<DetailsRead> {
  const result: DetailsRead = { read: [], failed: 0, colors: new Map() }
  if (collector.readDetail === undefined) return result
  const done = readBefore()
  const todo = new Map<string, ListingCandidate>()
  for (const l of listed) {
    if (!done.has(l.sourceKey) && l.traits.colors.length === 0 && !todo.has(l.sourceKey)) todo.set(l.sourceKey, l)
  }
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

/** The failures a later try can get past: the network's and the server's own. Every other one lasts. */
const PASSING_FAILURE = /^(network|timeout|robots-unreachable|http-5\d\d)$/

/** A listing with the colour words its own page gave, or as it was when they don't pass the schema. */
function withDetail(listing: ListingCandidate, colors: string[] | undefined): ListingCandidate {
  if (colors === undefined) return listing
  const parsed = ListingCandidate.safeParse({ ...listing, traits: { ...listing.traits, colors } })
  return parsed.success ? parsed.data : listing
}

/** A source's host, or null for an address that can't be read as one. */
function hostOf(url: string): string | null {
  try {
    return new URL(url).host
  } catch {
    return null
  }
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
