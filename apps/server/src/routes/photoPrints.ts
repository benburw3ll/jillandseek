import { PhotoName, SAVED_POSTS_SOURCE } from '@jillandseek/core'
import { Hono } from 'hono'
import { jsonError } from '../http/errors.ts'
import type { Log } from '../http/log.ts'
import type { PhotoOrder } from '../photo-prints/order.ts'
import type { RouteDeps } from './deps.ts'

// Photo prints (ADR-0011): the "Closest photo first" orders, and the two routes that turn a
// picture into a print. An order is ids and counts only, never a number for how close, and the
// sort is offered only with the model and a print on both sides. A picture sent here is read into
// a print and dropped: it is never written anywhere. The log holds ids and outcomes only.

const idOf = (text: string) =>
  Number.isSafeInteger(Number(text)) && /^[1-9]\d{0,15}$/.test(text) ? Number(text) : null

/** An order as the site gets it: offered or not, and when offered the ids and counts. */
const answer = (order: PhotoOrder | null) =>
  order === null ? { offered: false as const } : { offered: true, ...order }

export function photoPrintsRoutes(deps: RouteDeps & { log: Log }) {
  const prints = deps.prints
  return (
    new Hono()
      /** GET /api/photo-prints: whether the model is set up, so a screen offers a picture field only then. */
      .get('/photo-prints', async (c) => c.json({ ready: prints !== undefined && (await prints.model()) !== null }))
      /** GET /api/dogs/:id/photo-order: the dog's ranked listings, closest photo first, when offered. */
      .get('/dogs/:id/photo-order', async (c) => {
        const id = idOf(c.req.param('id'))
        if (id === null || deps.repo.getDog(id) === null) return jsonError(c, 404, 'not-found')
        return c.json(answer(prints === undefined ? null : await prints.dogOrder(id)))
      })
      /** GET /api/pairs/photo-order: for each lost post with a print, its pairs closest photo first. */
      .get('/pairs/photo-order', async (c) => {
        const orders = prints === undefined ? new Map<number, PhotoOrder>() : await prints.pairOrders()
        const offered = prints !== undefined && (await prints.model()) !== null
        return c.json({ offered, posts: [...orders].map(([lostId, order]) => ({ lostId, ...order })) })
      })
      /**
       * POST /api/photo-prints/dogs/:id/:name: a JPEG the site redrew from one of the dog's own
       * photos that is not a JPEG, read into that photo's print (ADR-0011 point 8).
       */
      .post('/photo-prints/dogs/:id/:name', async (c) => {
        const id = idOf(c.req.param('id'))
        const name = c.req.param('name')
        const dog = id === null || !PhotoName.safeParse(name).success ? null : deps.repo.getDog(id)
        if (id === null || dog === null || !dog.photos.includes(name)) return jsonError(c, 404, 'not-found')
        const outcome = prints === undefined ? 'off' : await prints.printDogPhoto(id, name, await bytesOf(c.req.raw))
        deps.log(`photo-prints: dog=${id} outcome=${outcome}`)
        return c.json({ outcome })
      })
      /** POST /api/photo-prints/posts/:id: a picture given for a saved post, read into its print and dropped. */
      .post('/photo-prints/posts/:id', async (c) => {
        const id = idOf(c.req.param('id'))
        const listing = id === null ? null : deps.repo.getListing(id)
        if (id === null || listing === null || listing.sourceId !== SAVED_POSTS_SOURCE) {
          return jsonError(c, 404, 'not-found')
        }
        const outcome = prints === undefined ? 'off' : await prints.printGivenPicture(id, await bytesOf(c.req.raw))
        deps.log(`photo-prints: post=${id} outcome=${outcome}`)
        return c.json({ outcome })
      })
  )
}

const bytesOf = async (req: Request) => new Uint8Array(await req.arrayBuffer())
