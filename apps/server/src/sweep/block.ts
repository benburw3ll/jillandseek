import type { BlockedReason, Source } from '@jillandseek/core'
import type { Repository } from '../db/repository.ts'

// A site's "no" is the whole site's (ADR-0002): when a read of one source is refused, that source
// and every automatic source read from the same host stop, and each waits for the owner to clear
// it. A list page, a listing's own page and a listing's photo are all refused the same way.

/** The failures a later try can get past: the network's and the server's own. Every other one lasts. */
export const PASSING_FAILURE = /^(network|timeout|robots-unreachable|http-5\d\d)$/

/** A source's host, or null for an address that can't be read as one. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

/** Blocks `source` and every other active automatic source on its host. */
export function blockHost(
  repo: Repository,
  source: Pick<Source, 'id' | 'url'>,
  reason: BlockedReason,
  at: string,
  log: (line: string) => void,
): void {
  repo.blockSource(source.id, reason, at)
  for (const other of repo.listSources()) {
    if (other.id === source.id || other.access !== 'automatic' || other.status !== 'active') continue
    if (hostOf(other.url) !== hostOf(source.url)) continue
    repo.blockSource(other.id, reason, at)
    log(`sweep: source=${other.id} blocked with=${source.id}`)
  }
}
