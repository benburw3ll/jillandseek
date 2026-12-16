import { type PostRead, readPost, SavePostsBody, type SavePostsResult } from '@jillandseek/core'
import { Hono } from 'hono'
import { z } from 'zod'
import { invalid, jsonError, readJson } from '../http/errors.ts'
import type { Log } from '../http/log.ts'
import type { RouteDeps } from './deps.ts'

// Saved posts (ADR-0009): a post the owner pastes in on Add a post, or the posts a look saved,
// sent by `pnpm posts:save`. Each is stored as a listing and searched at once: a lost post is
// paired, any other is scored against the missing dogs. Nothing here reads a site, calls a model or
// contacts anyone, and the log holds ids, counts and timings only, never a post's words.

/** The body of `POST /api/posts/read`: one post's words. */
const ReadBody = z.object({ text: z.string().max(20_000) })

const postId = (text: string) =>
  Number.isSafeInteger(Number(text)) && /^[1-9]\d{0,15}$/.test(text) ? Number(text) : null

export function postsRoutes(deps: RouteDeps & { log: Log }) {
  const now = () => deps.now().toISOString()
  return (
    new Hono()
      /** POST /api/posts/read: what the words of one post give, by rule. Nothing is stored. */
      .post('/posts/read', async (c) => {
        const read = await readJson(c)
        if (!read.ok) return read.response
        const body = ReadBody.safeParse(read.body)
        if (!body.success) return invalid(c, body.error)
        return c.json(readPost(body.data.text, now()) satisfies PostRead)
      })
      /**
       * POST /api/posts: saves 1 to 100 posts, each through the same checks, then searches once for
       * the whole batch, and only when something changed. The answer says per post whether it was
       * saved, updated, merged into a listing a list read, unchanged or refused with a code, in the order sent.
       */
      .post('/posts', async (c) => {
        const t0 = Date.now()
        const read = await readJson(c)
        if (!read.ok) return read.response
        const body = SavePostsBody.safeParse(read.body)
        if (!body.success) return invalid(c, body.error)
        const at = now()
        const saved = deps.repo.savePosts(body.data.posts, at)
        const counts = { saved: 0, updated: 0, merged: 0, unchanged: 0, refused: 0 }
        for (const r of saved) counts[r.outcome]++
        const searched = counts.saved + counts.updated + counts.merged > 0
        if (searched) {
          try {
            const m = deps.repo.matchMissingDogs(at)
            deps.log(`match: dogs=${m.dogs} failed=${m.failed}`)
          } catch {
            deps.log('match: failed code=match-error')
          }
          try {
            const p = deps.repo.pairLostListings(at)
            deps.log(`pairs: ran lost=${p.lostPosts} compared=${p.compared} kept=${p.kept} failed=${p.failed}`)
          } catch {
            deps.log('pairs: failed code=pair-error')
          }
        }
        const results = deps.repo.searchResults(saved)
        deps.log(
          `posts: saved=${counts.saved} updated=${counts.updated} merged=${counts.merged} unchanged=${counts.unchanged} refused=${counts.refused} ms=${Date.now() - t0}`,
        )
        return c.json({ results, counts, searched } satisfies SavePostsResult)
      })
      /** POST /api/posts/:id/reunited: takes a saved post off every search, with its pairs and matches. */
      .post('/posts/:id/reunited', (c) => {
        const id = postId(c.req.param('id'))
        const listing = id === null ? null : deps.repo.markReunited(id, now())
        if (listing === null) return jsonError(c, 404, 'not-found')
        deps.log(`posts: reunited id=${listing.id}`)
        return c.json(listing)
      })
      /** DELETE /api/posts/:id: deletes a saved post, and its pairs and matches with it. */
      .delete('/posts/:id', (c) => {
        const id = postId(c.req.param('id'))
        if (id === null || !deps.repo.deletePost(id)) return jsonError(c, 404, 'not-found')
        deps.log(`posts: deleted id=${id}`)
        return c.body(null, 204)
      })
  )
}
