import { HeldPairList, PairList } from '@jillandseek/core'
import { getJson, postJson } from './client.ts'

/**
 * What a list of pairs asks for: only the pairs across two sites, the ruled-out ones too (ADR-0012),
 * a page from 1, or the page that holds one lost post.
 */
export type PairQuery = { crossSite?: boolean; ruledOut?: boolean; page?: number; post?: number | null }

/** The query's words, only those that differ from the plain first page. */
export function pairsPath({ crossSite, ruledOut, page, post }: PairQuery = {}): string {
  const query = new URLSearchParams()
  if (crossSite) query.set('crossSite', 'true')
  if (ruledOut) query.set('ruledOut', 'true')
  if (page !== undefined && page > 1) query.set('page', String(page))
  if (post) query.set('post', String(post))
  const q = query.toString()
  return q === '' ? '/pairs' : `/pairs?${q}`
}

/**
 * GET /api/pairs: one page of the pairs, grouped by lost post, with their verdicts, what is held
 * and the last run (ADR-0008, ADR-0012).
 */
export function fetchPairs(signal?: AbortSignal, query: PairQuery = {}): Promise<PairList> {
  return getJson(pairsPath(query), PairList, signal)
}

/** POST /api/pairs: runs the pairing again now, and answers the fresh first page. */
export function rerunPairs(): Promise<PairList> {
  return postJson('/pairs', {}, PairList)
}

/** What the pairs by held dog ask for (#105): the ruled-out ones too, a page from 1, or the page that holds one held dog. */
export type HeldQuery = { ruledOut?: boolean; page?: number; dog?: number | null }

/** The held query's words: `by=held` and only those that differ from the plain first page. */
export function heldPath({ ruledOut, page, dog }: HeldQuery = {}): string {
  const query = new URLSearchParams({ by: 'held' })
  if (ruledOut) query.set('ruledOut', 'true')
  if (page !== undefined && page > 1) query.set('page', String(page))
  if (dog) query.set('dog', String(dog))
  return `/pairs?${query.toString()}`
}

/**
 * GET /api/pairs?by=held: one page of the dogs a pound holds now, the most urgent first, each with
 * the lost posts that might be it and their verdicts (#105, ADR-0012).
 */
export function fetchHeldPairs(signal?: AbortSignal, query: HeldQuery = {}): Promise<HeldPairList> {
  return getJson(heldPath(query), HeldPairList, signal)
}
