import type { HeldPairList, PairList } from '@jillandseek/core'
import { Hono } from 'hono'
import { jsonError } from '../http/errors.ts'
import type { Log } from '../http/log.ts'
import type { RouteDeps } from './deps.ts'

/** A whole number from 1 in a query, or undefined. */
const wholeOf = (text: string | undefined) =>
  text !== undefined && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : undefined

// The Lost posts page's routes (ADR-0008). A pair is a ranking and never an identification: the
// page shows a "possible pair" and the owner goes and sees the dog. Nothing here contacts anyone.

export function pairsRoutes(deps: RouteDeps & { log: Log }) {
  return (
    new Hono()
      /**
       * GET /api/pairs: one page of the pairs, grouped by lost post, with both their listings and
       * their verdicts; what is held; and the last run. `?crossSite=true` keeps only the pairs whose
       * two links are on different sites, `?ruledOut=true` shows the ruled-out ones too, `?page=`
       * is the page, from 1, and `?post=` asks for the page that holds that lost post.
       * `?by=held` answers by held dog instead (#105): each dog a pound holds now with its lost
       * posts, the most urgent dog first, with `ruledOut`, `page` and `dog`, the held listing whose
       * page is asked for.
       */
      .get('/pairs', (c) => {
        const ruledOut = c.req.query('ruledOut') === 'true'
        const page = wholeOf(c.req.query('page'))
        if (c.req.query('by') === 'held') {
          const dog = wholeOf(c.req.query('dog'))
          return c.json(
            deps.repo.listHeldPairs(deps.now().toISOString(), { ruledOut, page, dog }) satisfies HeldPairList,
          )
        }
        const crossSite = c.req.query('crossSite') === 'true'
        const post = wholeOf(c.req.query('post'))
        return c.json(deps.repo.listPairs({ crossSite, ruledOut, page, post }) satisfies PairList)
      })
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
