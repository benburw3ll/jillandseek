import type { PairList } from '@jillandseek/core'
import { Hono } from 'hono'
import { jsonError } from '../http/errors.ts'
import type { Log } from '../http/log.ts'
import type { RouteDeps } from './deps.ts'

// The Lost posts page's routes (ADR-0008). A pair is a ranking and never an identification: the
// page shows a "possible pair" and the owner goes and sees the dog. Nothing here contacts anyone.

export function pairsRoutes(deps: RouteDeps & { log: Log }) {
  return (
    new Hono()
      /**
       * GET /api/pairs: every pair of the lost posts with the best pairs, grouped by lost post,
       * with both their listings; what is held; and the last run.
       */
      .get('/pairs', (c) => c.json(deps.repo.listPairs() satisfies PairList))
      /**
       * POST /api/pairs: pairs every lost post now, from the page's button, then answers like the
       * GET. A failed run keeps the last pairs and answers a code. The body is not read: the guards
       * still need it to be JSON with the X-Jill-And-Seek header.
       */
      .post('/pairs', (c) => {
        const t0 = Date.now()
        try {
          const r = deps.repo.pairLostListings(deps.now().toISOString())
          deps.log(
            `pairs: ran lost=${r.lostPosts} compared=${r.compared} kept=${r.kept} failed=${r.failed} ms=${Date.now() - t0}`,
          )
        } catch {
          deps.log('pairs: failed code=pair-error')
          return jsonError(c, 500, 'pair-error')
        }
        return c.json(deps.repo.listPairs() satisfies PairList)
      })
  )
}
