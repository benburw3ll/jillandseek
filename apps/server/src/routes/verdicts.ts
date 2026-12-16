import { GiveVerdictBody, type PairVerdict, SaveVerdictsBody, type SaveVerdictsResult } from '@jillandseek/core'
import { Hono } from 'hono'
import { invalid, jsonError, readJson } from '../http/errors.ts'
import type { Log } from '../http/log.ts'
import type { RouteDeps } from './deps.ts'

// Verdicts (ADR-0012): what someone saw when they compared a pair's two dogs, given on Lost posts
// and the contact sheet, or by a look's file through `pnpm pairs:verdicts`. A verdict changes what
// is shown, never a score, and none says two dogs are the same dog. The log holds ids, counts and
// the verdict's word, never a note.

const listingId = (text: string) =>
  /^[1-9]\d{0,15}$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null

export function verdictsRoutes(deps: RouteDeps & { log: Log }) {
  return (
    new Hono()
      /**
       * POST /api/pairs/:lostId/:listingId/verdict: gives the pair a verdict and a short note, in
       * place of any given before between the same two dogs. Answers the verdict as held.
       */
      .post('/pairs/:lostId/:listingId/verdict', async (c) => {
        const lost = listingId(c.req.param('lostId'))
        const other = listingId(c.req.param('listingId'))
        if (lost === null || other === null) return jsonError(c, 404, 'not-found')
        const read = await readJson(c)
        if (!read.ok) return read.response
        const body = GiveVerdictBody.safeParse(read.body)
        if (!body.success) return invalid(c, body.error)
        const given = deps.repo.giveVerdict(lost, other, body.data, deps.now().toISOString())
        if (!given.ok) return jsonError(c, given.code === 'not-found' ? 404 : 400, given.code)
        deps.log(`verdicts: given lost=${lost} listing=${other} verdict=${given.verdict.verdict}`)
        return c.json(given.verdict satisfies PairVerdict)
      })
      /** DELETE /api/pairs/:lostId/:listingId/verdict: takes the pair's verdict back. */
      .delete('/pairs/:lostId/:listingId/verdict', (c) => {
        const lost = listingId(c.req.param('lostId'))
        const other = listingId(c.req.param('listingId'))
        if (lost === null || other === null || !deps.repo.takeBackVerdict(lost, other)) {
          return jsonError(c, 404, 'not-found')
        }
        deps.log(`verdicts: taken back lost=${lost} listing=${other}`)
        return c.body(null, 204)
      })
      /**
       * POST /api/verdicts: a look's verdicts, 1 to 100 lines, each naming its two posts by link or
       * by the look's key. Each line is placed alone: one result per line, in the order sent.
       */
      .post('/verdicts', async (c) => {
        const read = await readJson(c)
        if (!read.ok) return read.response
        const body = SaveVerdictsBody.safeParse(read.body)
        if (!body.success) return invalid(c, body.error)
        const results = deps.repo.saveVerdicts(body.data.verdicts, deps.now().toISOString())
        const counts = { saved: 0, refused: 0 }
        for (const r of results) counts[r.outcome]++
        deps.log(`verdicts: saved=${counts.saved} refused=${counts.refused}`)
        return c.json({ results, counts } satisfies SaveVerdictsResult)
      })
  )
}
