import type { Dog } from '@jillandseek/core'
import { z } from 'zod'
import { smallerCopy } from '../photo.ts'
import { getJson, postBytes } from './client.ts'
import { uploadPhoto } from './dogs.ts'

// Photo prints (ADR-0011): the "Closest photo first" orders, and the pictures the site redraws as
// a JPEG for a print. An order is ids and counts, never a number for how close.

const Order = z.object({
  /** The listings with a print, closest photo first. */
  order: z.array(z.number().int().positive()),
  /** How many listings' photos were compared. */
  compared: z.number().int().nonnegative(),
  /** How many photos on the other side they were compared with. */
  from: z.number().int().nonnegative(),
})
export type PhotoOrder = z.infer<typeof Order>

const DogPhotoOrder = z.union([z.object({ offered: z.literal(false) }), Order.extend({ offered: z.literal(true) })])

const PairPhotoOrders = z.object({
  offered: z.boolean(),
  posts: z.array(Order.extend({ lostId: z.number().int().positive() })),
})
type PairPhotoOrders = z.infer<typeof PairPhotoOrders>

const PrintAnswer = z.object({ outcome: z.string() })

/** GET /api/photo-prints: whether the photo model is set up on this computer. */
export async function fetchPhotoPrintsReady(signal?: AbortSignal): Promise<boolean> {
  return (await getJson('/photo-prints', z.object({ ready: z.boolean() }), signal)).ready
}

/** GET /api/dogs/:id/photo-order: the dog's listings closest photo first, or null when not offered. */
export async function fetchDogPhotoOrder(dogId: number, signal?: AbortSignal): Promise<PhotoOrder | null> {
  const answer = await getJson(`/dogs/${dogId}/photo-order`, DogPhotoOrder, signal)
  return answer.offered ? answer : null
}

/** One request serves every lost post on the page; a later page load asks again. */
let pairOrders: { at: number; answer: Promise<Map<number, PhotoOrder>> } | null = null
const PAIR_ORDERS_FRESH_MS = 5_000

/** GET /api/pairs/photo-order: for each lost post with a print, its pairs closest photo first. */
export function fetchPairPhotoOrders(): Promise<Map<number, PhotoOrder>> {
  const now = Date.now()
  if (pairOrders === null || now - pairOrders.at > PAIR_ORDERS_FRESH_MS) {
    const answer = getJson('/pairs/photo-order', PairPhotoOrders).then(
      (a: PairPhotoOrders) => new Map(a.offered ? a.posts.map((p) => [p.lostId, p]) : []),
    )
    answer.catch(() => {
      pairOrders = null
    })
    pairOrders = { at: now, answer }
  }
  return pairOrders.answer
}

/**
 * Uploads one of the dog's photos. A photo that isn't a JPEG gets no print from the server, so the
 * site redraws it as one and sends that for its print (ADR-0011 point 8). The photo is saved
 * whatever comes of the print.
 */
export async function uploadPhotoWithPrint(dogId: number, file: Blob): Promise<Dog> {
  const dog = await uploadPhoto(dogId, file)
  const name = dog.photos.at(-1)
  if (file.type !== 'image/jpeg' && name !== undefined) {
    try {
      const copy = await smallerCopy(file)
      if (copy.type === 'image/jpeg') await postBytes(`/photo-prints/dogs/${dogId}/${name}`, copy, PrintAnswer)
    } catch {
      // No print for this photo: the sort leaves it out.
    }
  }
  return dog
}

/**
 * POST /api/photo-prints/posts/:id: a picture given while adding a post, redrawn as a JPEG and read
 * into the saved post's print. The server keeps no copy. Answers the outcome ('made', 'off', ...).
 */
export async function givePostPicture(listingId: number, picture: Blob): Promise<string> {
  const copy = await smallerCopy(picture)
  return (await postBytes(`/photo-prints/posts/${listingId}`, copy, PrintAnswer)).outcome
}
