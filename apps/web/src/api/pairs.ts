import { PairList } from '@jillandseek/core'
import { getJson, postJson } from './client.ts'

/**
 * GET /api/pairs: every pair of the lost posts with the best pairs, grouped by lost post, with
 * what is held and the last run (ADR-0008).
 */
export function fetchPairs(signal?: AbortSignal): Promise<PairList> {
  return getJson('/pairs', PairList, signal)
}

/** POST /api/pairs: runs the pairing again now, and answers the fresh list. */
export function rerunPairs(): Promise<PairList> {
  return postJson('/pairs', {}, PairList)
}
