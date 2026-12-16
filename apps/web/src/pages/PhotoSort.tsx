import { type ReactNode, useEffect, useId, useState } from 'react'
import { fetchDogPhotoOrder, fetchPairPhotoOrders, type PhotoOrder } from '../api/photoPrints.ts'
import { Choice } from '../components/Choice.tsx'
import './photo-sort.css'

// "Closest photo first" (ADR-0011 point 2): an order the person picks, on a dog's page and for a
// lost post's candidates. It moves cards and nothing else: no band, reason or default order
// changes, and the words say how many photos were compared, never that two dogs look alike. It is
// offered only when the server says the model is set up and both sides have a photo print.

type Sort = 'usual' | 'photo'

export type PhotoSort = {
  /** The items in the order the person picked: closest photo first, or as they came. */
  sorted: <T>(items: readonly T[], idOf: (item: T) => number) => T[]
  /** Whether the closest photo comes first now: the list's name says so. */
  active: boolean
  /** The choice and its count, or null when the sort isn't offered. */
  control: ReactNode
}

/** The items the order names first, closest photo first, then every other one as it came. */
export function inPhotoOrder<T>(items: readonly T[], order: readonly number[], idOf: (item: T) => number): T[] {
  const place = new Map(order.map((id, i) => [id, i]))
  const named = items.filter((item) => place.has(idOf(item)))
  named.sort((a, b) => (place.get(idOf(a)) ?? 0) - (place.get(idOf(b)) ?? 0))
  return [...named, ...items.filter((item) => !place.has(idOf(item)))]
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function useChosenOrder(order: PhotoOrder | null, usual: string, note: (order: PhotoOrder) => string): PhotoSort {
  const id = useId()
  const [sort, setSort] = useState<Sort>('usual')
  const active = order !== null && sort === 'photo'
  return {
    active,
    sorted: (items, idOf) => (active ? inPhotoOrder(items, order.order, idOf) : [...items]),
    control:
      order === null ? null : (
        <div className="photo-sort">
          <Choice
            id={id}
            label="Order"
            value={sort}
            options={['usual', 'photo'] as const}
            words={{ usual, photo: 'Closest photo first' }}
            onChange={setSort}
            describedBy={`${id}-note`}
          />
          <p id={`${id}-note`} className="photo-sort__note">
            {note(order)}
          </p>
        </div>
      ),
  }
}

/** The sort on a dog's page. `ranAt` asks again after matching runs. */
export function useDogPhotoSort(dogId: number, ranAt: string | null | undefined): PhotoSort {
  const [order, setOrder] = useState<PhotoOrder | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new matching run is a reason to ask again
  useEffect(() => {
    const abort = new AbortController()
    fetchDogPhotoOrder(dogId, abort.signal).then(
      (o) => abort.signal.aborted || setOrder(o),
      () => abort.signal.aborted || setOrder(null),
    )
    return () => abort.abort()
  }, [dogId, ranAt])
  return useChosenOrder(
    order,
    'Best match first',
    (o) =>
      `${count(o.compared, "listing's photo", "listings' photos")} compared with ${o.from === 1 ? "your dog's photo" : `your dog's ${o.from} photos`}. Listings with no photo to compare follow in the usual order.`,
  )
}

/** The sort for one lost post's candidates. */
export function useLostPostPhotoSort(lostId: number): PhotoSort {
  const [order, setOrder] = useState<PhotoOrder | null>(null)
  useEffect(() => {
    let live = true
    fetchPairPhotoOrders().then(
      (orders) => live && setOrder(orders.get(lostId) ?? null),
      () => live && setOrder(null),
    )
    return () => {
      live = false
    }
  }, [lostId])
  return useChosenOrder(
    order,
    'Best pair first',
    (o) =>
      `${count(o.compared, "candidate's photo", "candidates' photos")} compared with the lost post's. Candidates with no photo to compare follow in the usual order.`,
  )
}
