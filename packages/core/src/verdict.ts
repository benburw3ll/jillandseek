import { z } from 'zod'
import { Instant } from './time.ts'

// A verdict is what someone saw when they compared a pair's two dogs (ADR-0012). None of the three
// says the dogs are the same dog (ADR-0001 point 3), and none changes a score, a band or a reason:
// it changes only what is shown. The owner gives one on the screens, or a look through the API.

/** `not-it`: not this dog. `maybe`: can't tell from here. `likely`: worth a message. */
export const Verdict = z.enum(['not-it', 'maybe', 'likely'])
export type Verdict = z.infer<typeof Verdict>

/** The longest note: what decided it, in a few words. */
export const MAX_VERDICT_NOTE = 300

const Note = z.string().trim().max(MAX_VERDICT_NOTE)

/** A pair's verdict as the lists show it. The note may be empty. */
export const PairVerdict = z.object({ verdict: Verdict, note: Note, decidedAt: Instant })
export type PairVerdict = z.infer<typeof PairVerdict>

/** The body of `POST /api/pairs/:lostId/:listingId/verdict`, which gives one or replaces it. */
export const GiveVerdictBody = z.object({ verdict: Verdict, note: Note.default('') })
export type GiveVerdictBody = z.input<typeof GiveVerdictBody>

/** One post named by a look: its link, or the short key the look saved it with. */
const PostName = z.string().trim().min(1).max(2000)

/**
 * One line of a look's verdicts file, as `POST /api/verdicts` takes it. Each side is a link or a
 * look's key; the lost post may be on either side, and the app puts it first.
 */
export const VerdictLine = z.object({ lost: PostName, other: PostName, verdict: Verdict, note: Note.default('') })
export type VerdictLine = z.infer<typeof VerdictLine>

/** The most lines one request carries. Each is checked alone, so a bad one never stops the rest. */
export const MAX_VERDICT_LINES = 100

export const SaveVerdictsBody = z.object({ verdicts: z.array(z.unknown()).min(1).max(MAX_VERDICT_LINES) })

/**
 * Why a line was not saved: `invalid` (its shape; `fields` names which), `not-found` (a side names
 * no post held), `ambiguous` (a link names more than one dog: give the key), `not-a-pair` (not one
 * lost post and one other listing) or `same-dog` (both sides are one dog held twice).
 */
export const VerdictRefusal = z.enum(['invalid', 'not-found', 'ambiguous', 'not-a-pair', 'same-dog'])
export type VerdictRefusal = z.infer<typeof VerdictRefusal>

export const VerdictLineResult = z.object({
  outcome: z.enum(['saved', 'refused']),
  code: VerdictRefusal.nullable(),
  /** For `invalid`, the fields at fault; for `not-found` and `ambiguous`, the side. */
  fields: z.array(z.string()),
})
export type VerdictLineResult = z.infer<typeof VerdictLineResult>

/** The answer of `POST /api/verdicts`: one result per line, in the order sent, and the counts. */
export const SaveVerdictsResult = z.object({
  results: z.array(VerdictLineResult),
  counts: z.object({ saved: z.number().int().min(0), refused: z.number().int().min(0) }),
})
export type SaveVerdictsResult = z.infer<typeof SaveVerdictsResult>

/** The order a lost post's pairs show in: likely, then maybe, then not compared, then ruled out. */
export function verdictRank(verdict: Verdict | null | undefined): number {
  if (verdict === 'likely') return 0
  if (verdict === 'maybe') return 1
  if (verdict === 'not-it') return 3
  return 2
}
