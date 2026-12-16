import { type GiveVerdictBody, PairVerdict } from '@jillandseek/core'
import { deleteJson, postJson } from './client.ts'

// Verdicts (ADR-0012): what the owner saw when they compared a pair's two dogs.

/** POST /api/pairs/:lostId/:listingId/verdict: gives the pair a verdict, in place of any before. */
export function giveVerdict(lostId: number, listingId: number, body: GiveVerdictBody): Promise<PairVerdict> {
  return postJson(`/pairs/${lostId}/${listingId}/verdict`, body, PairVerdict)
}

/** DELETE /api/pairs/:lostId/:listingId/verdict: takes the pair's verdict back. */
export function takeBackVerdict(lostId: number, listingId: number): Promise<void> {
  return deleteJson(`/pairs/${lostId}/${listingId}/verdict`, null)
}
