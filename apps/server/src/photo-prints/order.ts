import type { PrintsToCompare } from '../db/prints.ts'

// "Closest photo first" (ADR-0011 point 2): an order the person picks, and nothing more. It
// answers the listings' ids, closest first, and how many were compared: never a number for how
// close, so no screen can show one or read it as two dogs being alike.

/** The order a sort answers: ids closest first, and the counts the screen says. */
export type PhotoOrder = {
  /** The listings with a print, closest photo first. Every other listing keeps its place after them. */
  order: number[]
  /** How many listings' photos were compared. */
  compared: number
  /** How many photos on the other side they were compared with. */
  from: number
}

const dot = (a: Float32Array, b: Float32Array) => {
  let sum = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) sum += (a[i] ?? 0) * (b[i] ?? 0)
  return sum
}

/**
 * Orders the candidates by their closest print to any of `from`'s (prints have length one, so the
 * dot product is the cosine). Ties keep the order the candidates were given in. Null when there
 * is nothing to compare: no print on one side or the other.
 */
export function closestPhotoFirst(prints: PrintsToCompare): PhotoOrder | null {
  if (prints.from.length === 0 || prints.candidates.size === 0) return null
  const scored = [...prints.candidates].map(([id, print], at) => ({
    id,
    at,
    near: Math.max(...prints.from.map((f) => dot(f, print))),
  }))
  scored.sort((a, b) => b.near - a.near || a.at - b.at)
  return { order: scored.map((s) => s.id), compared: scored.length, from: prints.from.length }
}
