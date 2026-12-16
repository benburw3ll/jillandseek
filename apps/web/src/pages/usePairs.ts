import type { HeldPairList, PairedListings, PairList, PairVerdict, VerdictCounts } from '@jillandseek/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchHeldPairs, fetchPairs, type HeldQuery, heldPath, type PairQuery, pairsPath } from '../api/pairs.ts'

// The pairs a page shows, for Lost posts and the contact sheet, by lost post or by held dog (#105).
// Every request is numbered, and only the newest one's answer is shown: a late answer to a switch
// flipped since never paints over a newer one. A request made after a click reads the query as it
// is then, never as it was.

export type ListLoad<L, Q> = {
  /** The list shown, or null before the first answer. */
  list: L | null
  /** Whether the newest request failed. */
  failed: boolean
  /**
   * Runs `get` as the newest request. Its answer is shown only if nothing newer was asked for
   * since; answers whether it was. Throws when it failed and is still the newest.
   */
  show: (get: () => Promise<L>) => Promise<boolean>
  /** Changes the list shown in place, as a verdict does. */
  change: (update: (list: L) => L) => void
  /** The query as it is now. */
  query: () => Q
}

export type PairsLoad = ListLoad<PairList, PairQuery>
export type HeldPairsLoad = ListLoad<HeldPairList, HeldQuery>

/** The pairs by lost post. */
export function usePairs(query: PairQuery): PairsLoad {
  return useList(query, pairsPath(query), fetchPairs)
}

/** The pairs by held dog (#105). */
export function useHeldPairs(query: HeldQuery): HeldPairsLoad {
  return useList(query, heldPath(query), fetchHeldPairs)
}

/** One list, asked for again whenever its path changes. */
function useList<L, Q>(query: Q, key: string, fetch: (signal: undefined, query: Q) => Promise<L>): ListLoad<L, Q> {
  const [list, setList] = useState<L | null>(null)
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const current = useRef(query)
  current.current = query
  const fetchList = useRef(fetch)
  fetchList.current = fetch

  const show = useCallback(async (get: () => Promise<L>) => {
    const n = ++latest.current
    let answer: L
    try {
      answer = await get()
    } catch (error) {
      if (n !== latest.current) return false
      setFailed(true)
      throw error
    }
    if (n !== latest.current) return false
    setList(answer)
    setFailed(false)
    return true
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the query's path is what changes it.
  useEffect(() => {
    show(() => fetchList.current(undefined, current.current)).catch(() => {})
  }, [key, show])
  // A page that goes away shows no late answer.
  useEffect(
    () => () => {
      latest.current++
    },
    [],
  )

  const change = useCallback((update: (list: L) => L) => {
    setList((l) => (l === null ? l : update(l)))
  }, [])

  return { list, failed, show, change, query: () => current.current }
}

/**
 * Sends the focus, once the list has drawn again, to the first of these elements that is on the
 * page: what it was on has gone, and the page itself is no place to leave it.
 */
export function usePendingFocus(drawn: unknown) {
  const pending = useRef<string[] | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new drawing of the list is the moment.
  useEffect(() => {
    const ids = pending.current
    if (ids === null) return
    pending.current = null
    for (const id of ids) {
      const el = document.getElementById(id)
      if (el === null) continue
      el.focus()
      el.scrollIntoView?.({ block: 'nearest' })
      return
    }
  }, [drawn])
  return useCallback((ids: string[] | null) => {
    pending.current = ids
  }, [])
}

/** One pair's verdict changed in a list of pairs: what it was and is, and the verdict counts with it. */
type Judged = {
  items: PairedListings[]
  was: PairVerdict['verdict'] | null
  now: PairVerdict['verdict'] | null
  verdicts: VerdictCounts
}

/**
 * The items with one pair's verdict changed: a ruled-out pair leaves at once, unless the ruled-out
 * ones are shown. Null when the pair isn't among them.
 */
function judged(
  items: readonly PairedListings[],
  verdicts: VerdictCounts,
  lostId: number,
  listingId: number,
  verdict: PairVerdict | null,
  keepRuledOut: boolean,
): Judged | null {
  const item = items.find((i) => i.lost.id === lostId && i.listing.id === listingId)
  if (item === undefined) return null
  const was = item.verdict?.verdict ?? null
  const now = verdict?.verdict ?? null
  const kept = items.flatMap((i) => (i !== item ? [i] : now === 'not-it' && !keepRuledOut ? [] : [{ ...i, verdict }]))
  const counts = { ...verdicts }
  const tally = (v: typeof was, by: number) => {
    if (v === 'not-it') counts.ruledOut += by
    else if (v === 'maybe') counts.maybe += by
    else if (v === 'likely') counts.likely += by
  }
  tally(was, -1)
  tally(now, 1)
  return { items: kept, was, now, verdicts: counts }
}

/** Whether any of these pairs is not ruled out. */
const live = (items: readonly PairedListings[]) => items.some((i) => i.verdict?.verdict !== 'not-it')

/** How many pairs leave or come back to the counts of pairs not ruled out. */
const pairsMoved = ({ was, now }: Judged) => (was === 'not-it' ? 1 : 0) - (now === 'not-it' ? 1 : 0)

/**
 * The list with one pair's verdict changed, and the counts with it: a ruled-out pair leaves at once,
 * unless the ruled-out ones are shown. Everything else stays where it is, so nothing moves under
 * the person judging; the next load puts the pairs in their order.
 */
export function withVerdict(
  list: PairList,
  lostId: number,
  listingId: number,
  verdict: PairVerdict | null,
  keepRuledOut: boolean,
): PairList {
  const change = judged(list.items, list.verdicts, lostId, listingId, verdict, keepRuledOut)
  if (change === null) return list
  const ofPost = (of: readonly PairedListings[]) => live(of.filter((i) => i.lost.id === lostId))
  const counts = { ...list.counts }
  counts.pairs += pairsMoved(change)
  counts.pairedLostPosts += (ofPost(change.items) ? 1 : 0) - (ofPost(list.items) ? 1 : 0)
  return { ...list, items: change.items, verdicts: change.verdicts, counts }
}

/** The same for the pairs by held dog (#105): the held dog's row keeps its place, even when left empty. */
export function withHeldVerdict(
  list: HeldPairList,
  lostId: number,
  listingId: number,
  verdict: PairVerdict | null,
  keepRuledOut: boolean,
): HeldPairList {
  let verdicts = list.verdicts
  const counts = { ...list.counts }
  const rows = list.rows.map((row) => {
    const change = judged(row.pairs, verdicts, lostId, listingId, verdict, keepRuledOut)
    if (change === null) return row
    verdicts = change.verdicts
    counts.pairs += pairsMoved(change)
    counts.heldPaired += (live(change.items) ? 1 : 0) - (live(row.pairs) ? 1 : 0)
    return { ...row, pairs: change.items }
  })
  return { ...list, rows, verdicts, counts }
}
