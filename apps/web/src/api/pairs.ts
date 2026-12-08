import { PairList } from '@jillandseek/core'
import { getJson, postJson } from './client.ts'

/** GET /api/pairs: every kept pair, best first, with what is held and the last run (ADR-0008). */
export function fetchPairs(signal?: AbortSignal): Promise<PairList> {
  return getJson('/pairs', PairList, signal)
}

/** POST /api/pairs: runs the pairing again now, and answers the fresh list. */
export function rerunPairs(): Promise<PairList> {
  return postJson('/pairs', {}, PairList)
}
