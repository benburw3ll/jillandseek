import { existsSync, readdirSync } from 'node:fs'
import { type ListingCandidateInput, SAVED_POSTS_SOURCE } from '@jillandseek/core'
import {
  type Collector,
  type FetchedImage,
  type FetchedPage,
  registryEntries,
  type SharedFetcher,
  SourceBlocked,
} from '@jillandseek/sources'
import { describe, expect, it } from 'vitest'
import { createFakeAiClient } from '../ai/fake.ts'
import { createApp } from '../app.ts'
import { DEFAULT_PORT } from '../settings.ts'
import { runSweep } from '../sweep/sweep.ts'
import { tempStore } from '../sweep/testStore.ts'
import type { PhotoEncoder } from './encoder.ts'
import { fakeEncoder, madeUpJpeg } from './fake.ts'
import { createPhotoPrints } from './service.ts'

// Photo prints with the stand-in model and made-up pictures (ADR-0011 point 9): a made-up pound,
// a made-up dog in a made-up town, and "JPEGs" that are a marker and a filler. No file, no network.

const T0 = '2026-01-10T12:00:00.000Z'
const entry = {
  id: 'zorbulon-pound',
  name: 'Zorbulon Pound',
  url: 'https://pound.example.com/strays',
  region: 'Zorbulon County',
  listingKinds: ['shelter-stray' as const],
  access: 'automatic' as const,
  collector: 'zorbulon-strays',
  checkedOn: '2026-01-10',
  checkNote: 'Made up for a test.',
}
const sister = { ...entry, id: 'zorbulon-found', name: 'Zorbulon Found', collector: 'zorbulon-found' }

/** A key starting `nopic` has the pound's made-up stand-in address; `shared` ones share one address. */
const photoAddress = (key: string) =>
  key.startsWith('nopic')
    ? 'https://pound.example.com/Content/Images/No_pic_t.jpg'
    : key.startsWith('shared')
      ? 'https://pound.example.com/photos/shared.jpg'
      : `https://pound.example.com/photos/${key}.jpg`

const listed = (key: string): ListingCandidateInput => ({
  sourceId: 'zorbulon-pound',
  sourceKey: key,
  url: `https://pound.example.com/strays/${key}`,
  kind: 'shelter-stray',
  species: 'dog',
  photoUrls: [photoAddress(key)],
  traits: { breeds: ['Quux Hound'], colors: ['teal'] },
})

const OWN = `127.0.0.1:${DEFAULT_PORT}`
const DOG_PHOTO = madeUpJpeg([10, 20, 30, 40])

/** A store, a made-up pound with these listings, and pictures served by key. */
function setup(
  pictures: Record<string, Uint8Array<ArrayBuffer> | Error>,
  encoder: PhotoEncoder | null = fakeEncoder(),
) {
  const store = tempStore(T0)
  store.repo.syncSources([...registryEntries.filter((e) => e.id === SAVED_POSTS_SOURCE), entry, sister])
  const asked: string[] = []
  const lines: string[] = []
  const fetcher: SharedFetcher = {
    forSource: (url) => ({
      async get(): Promise<FetchedPage> {
        return { url, status: 200, contentType: 'text/plain', body: Object.keys(pictures).join(',') }
      },
    }),
    imagesFor: () => ({
      async getImage(url): Promise<FetchedImage> {
        asked.push(url)
        const key = url.split('/').pop()?.replace('.jpg', '') ?? ''
        const picture = pictures[key]
        if (picture === undefined) throw new Error('no such picture')
        if (picture instanceof Error) throw picture
        return { url, contentType: 'image/jpeg', bytes: picture }
      },
    }),
  }
  const collector: Collector = {
    id: 'zorbulon-strays',
    sourceId: 'zorbulon-pound',
    minIntervalMinutes: 30,
    fetchPages: async (f) => [await f.get(entry.url)],
    parse: (page) => page.body.split(',').filter(Boolean).map(listed),
  }
  const now = () => new Date(T0)
  const log = (l: string) => lines.push(l)
  const prints = createPhotoPrints({ repo: store.repo, cacheDir: store.home.cacheDir, now, log, encoder })
  const app = createApp({
    repo: store.repo,
    prints,
    now,
    version: '0.1.0',
    schemaVersion: store.schemaVersion,
    dataHomeWritable: () => true,
    ai: createFakeAiClient({ fail: 'ai_off', status: { enabled: false } }),
    ports: [DEFAULT_PORT],
    log,
  })
  const idOf = (key: string) => store.repo.listListings().items.find((l) => l.sourceKey === key)?.id ?? 0
  return {
    store,
    prints,
    asked,
    lines,
    idOf,
    sweep: () => runSweep({ repo: store.repo, collectors: [collector], fetcher, now, log, prints }),
    get: (path: string) => app.request(`http://${OWN}${path}`, { headers: { host: OWN } }),
    postImage: (path: string, bytes: Uint8Array<ArrayBuffer>) =>
      app.request(`http://${OWN}${path}`, {
        method: 'POST',
        headers: { host: OWN, 'content-type': 'image/jpeg', 'x-jill-and-seek': '1' },
        body: bytes,
      }),
    /** A missing dog with one photo, saved before the sweep so the sweep matches it. */
    addDog: async () => {
      const dog = store.repo.createDog({ lastSeenAt: T0, lastSeenTown: 'Quuxville' }, T0)
      const added = store.repo.addPhoto(dog.id, DOG_PHOTO, T0)
      if (!added.ok) throw new Error('photo not added')
      await prints.printDogPhoto(dog.id, added.name, DOG_PHOTO)
      return { id: dog.id, photo: added.name }
    },
  }
}

describe('photo prints', () => {
  it("puts the dog's own other photo first when the person picks it, and says how many were compared", async () => {
    const s = setup({
      'Z-1': madeUpJpeg([200, 210, 220]),
      'Z-2': madeUpJpeg([10, 20, 30, 41]),
      'Z-3': madeUpJpeg([90, 91]),
    })
    const dog = await s.addDog()
    await s.sweep()
    expect(s.asked).toHaveLength(3)

    const res = await s.get(`/api/dogs/${dog.id}/photo-order`)
    const body = (await res.json()) as { offered: boolean; order: number[]; compared: number; from: number }
    expect(body).toMatchObject({ offered: true, compared: 3, from: 1 })
    expect(await (await s.get('/api/photo-prints')).json()).toEqual({ ready: true })
    expect(body.order[0]).toBe(s.idOf('Z-2'))
    // An order and counts, never a number for how close.
    expect(JSON.stringify(body)).not.toMatch(/\d\.\d/)
    // The default order and the bands are untouched.
    expect(s.store.repo.listMatchedListings(dog.id).items).toHaveLength(3)
  })

  it('gives a picture met on two listings no print, the one made first included', async () => {
    const stand = madeUpJpeg([7, 7, 8])
    const s = setup({ 'Z-1': stand, 'Z-2': madeUpJpeg([1, 2, 3]), 'Z-3': stand })
    await s.sweep()
    expect(s.store.repo.printCounts()).toMatchObject({ made: 1, repeat: 2 })
  })

  it('reads no picture whose address names no picture or is on another listing, and gives it no print', async () => {
    const s = setup({
      nopic: madeUpJpeg([1]),
      'shared-1': madeUpJpeg([2]),
      'Z-4': madeUpJpeg([3]),
    })
    const dog = await s.addDog()
    // The same address on another source's listing: one list's own repeats never get this far (#102).
    s.store.repo.recordRead(sister.id, [{ ...listed('shared-2'), sourceId: sister.id }], true, T0)
    await s.sweep()
    expect(s.asked.map((u) => u.split('/').pop())).toEqual(['Z-4.jpg'])
    expect(s.store.repo.printCounts()).toMatchObject({ made: 2, repeat: 3 })
    expect(await (await s.get(`/api/dogs/${dog.id}/photo-order`)).json()).toMatchObject({ compared: 1 })
  })

  it('stops at a refused photo, blocks every source on that host, and keeps the sweep', async () => {
    // Newest first: Z-3, then Z-2, which is refused, and Z-1 is never asked for.
    const s = setup({ 'Z-1': madeUpJpeg([3, 4]), 'Z-2': new SourceBlocked('http-403'), 'Z-3': madeUpJpeg([1, 2]) })
    const id = await s.sweep()
    expect(s.asked.map((u) => u.split('/').pop())).toEqual(['Z-3.jpg', 'Z-2.jpg'])
    expect(s.store.repo.getSource('zorbulon-pound')?.status).toBe('blocked')
    expect(s.store.repo.getSource('zorbulon-found')?.status).toBe('blocked')
    expect(s.store.repo.listSweeps()[0]).toMatchObject({ id, counts: { listingsNew: 3 } })
  })

  it('deletes a print with its photo, its dog and its listing', async () => {
    const s = setup({ 'Z-1': madeUpJpeg([200, 210]) })
    const dog = await s.addDog()
    await s.sweep()
    expect(s.store.repo.printCounts().made).toBe(2)
    s.store.repo.removePhoto(dog.id, dog.photo, T0)
    expect(s.store.repo.printCounts().made).toBe(1)
    s.store.db.prepare('DELETE FROM listings WHERE id = ?').run(s.idOf('Z-1'))
    expect(s.store.repo.printCounts().made).toBe(0)
  })

  it('without the model reads no photo and offers no sort', async () => {
    const s = setup({ 'Z-1': madeUpJpeg([10, 20, 30, 40]) }, null)
    const dog = await s.addDog()
    await s.sweep()
    expect(s.asked).toEqual([])
    expect(await (await s.get(`/api/dogs/${dog.id}/photo-order`)).json()).toEqual({ offered: false })
    expect(await (await s.get('/api/pairs/photo-order')).json()).toEqual({ offered: false, posts: [] })
    expect(await (await s.get('/api/photo-prints')).json()).toEqual({ ready: false })
  })

  it('reads a picture given for a saved post into its print and keeps no copy of it', async () => {
    const s = setup({})
    const saved = s.store.repo.savePosts(
      [{ link: 'https://board.example.org/lost/1', kind: 'lost', extra: 'Lost dog.' }],
      T0,
    )
    const id = saved[0]?.id ?? 0
    expect(id).toBeGreaterThan(0)
    const res = await s.postImage(`/api/photo-prints/posts/${id}`, madeUpJpeg([5, 6]))
    expect(await res.json()).toEqual({ outcome: 'made' })
    expect(s.store.repo.printCounts().made).toBe(1)
    const photosDir = `${s.store.home.root}/photos`
    expect(existsSync(photosDir) ? readdirSync(photosDir) : []).toEqual([])
    // Only a saved post takes a given picture.
    expect((await s.postImage(`/api/photo-prints/posts/${id + 1}`, madeUpJpeg([5]))).status).toBe(404)
  })
})
