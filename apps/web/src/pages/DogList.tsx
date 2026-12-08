import type { Dog } from '@jillandseek/core'
import { useState } from 'react'
import { Link } from 'wouter'
import { deleteDog, fetchDogs, photoUrl, updateDog } from '../api/dogs.ts'
import { dayOf } from '../components/days.ts'
import { Icon } from '../components/Icon.tsx'
import { useLoad } from '../useLoad.ts'

// The dogs list (#17): missing and found dogs, with edit and "mark found". Marking a dog found
// starts its deletion clock: it and its photos are deleted 30 days later (ADR-0003).

// The day on this computer's clock, where the form took it. The stored moment's first ten
// characters are UTC's day, which is already the next one for an evening in Minnesota.
const day = (moment: string) => dayOf(new Date(moment))

/** Focuses an element after React has drawn it, so a button that swaps never drops focus to the page. */
const focusLater = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus())

export function DogList() {
  const load = useLoad((signal) => fetchDogs(signal))
  const [dogs, setDogs] = useState<Dog[] | null>(null)
  const [message, setMessage] = useState('')
  const [confirming, setConfirming] = useState<number | null>(null)
  const list = dogs ?? (load.state === 'ready' ? load.data : null)

  const replace = (next: Dog) => setDogs((list ?? []).map((d) => (d.id === next.id ? next : d)))

  const mark = async (dog: Dog, status: Dog['status']) => {
    try {
      replace(await updateDog(dog.id, { status }))
      focusLater(`dog-${dog.id}-status`)
      setMessage(
        status === 'found'
          ? 'Marked found. It and its photos are deleted after the set number of days (30 unless changed).'
          : 'Marked missing again.',
      )
    } catch {
      setMessage('That could not be saved. Check that Jill and Seek is running.')
    }
  }

  const remove = async (dog: Dog) => {
    try {
      await deleteDog(dog.id)
      setDogs((list ?? []).filter((d) => d.id !== dog.id))
      setConfirming(null)
      setMessage('The dog and its photos were deleted.')
      focusLater('dogs-status')
    } catch {
      setMessage('The dog could not be deleted. Check that Jill and Seek is running.')
    }
  }

  return (
    <>
      <p className="status" role="status" id="dogs-status" tabIndex={-1}>
        {message}
      </p>
      {load.state === 'loading' && <p aria-busy="true">Loading your dogs…</p>}
      {load.state === 'error' && (
        <p role="alert">Your dogs could not be loaded. Check that Jill and Seek's server is running.</p>
      )}
      {list !== null && list.length === 0 && (
        <div className="empty">
          <p>No dogs yet. A dog you save above shows here.</p>
        </div>
      )}
      {list !== null && list.length > 0 && (
        <ul className="dog-rows">
          {list.map((dog) => {
            const name = dog.label ?? `Dog ${dog.id}`
            const photo = dog.photos[0]
            return (
              <li key={dog.id} className="dog-row">
                <div className="dog-row__what">
                  {photo !== undefined ? (
                    <img className="dog-row__photo" src={photoUrl(dog.id, photo)} alt="" loading="lazy" />
                  ) : (
                    <span className="dog-row__photo dog-row__photo--none" aria-hidden="true" />
                  )}
                  <div className="dog-row__words">
                    <strong>{name}</strong>
                    <span className={dog.status === 'found' ? 'tag tag--solid' : 'tag'}>
                      {dog.status === 'found' ? `Found ${day(dog.foundAt ?? dog.updatedAt)}` : 'Missing'}
                    </span>
                    <span className="dog-row__where">
                      Last seen in {dog.lastSeenTown}, {day(dog.lastSeenAt)}
                    </span>
                  </div>
                </div>
                <div className="dog-row__actions">
                  {confirming === dog.id ? (
                    <>
                      <button
                        type="button"
                        id={`dog-${dog.id}-confirm`}
                        className="button button--danger button--small"
                        onClick={() => remove(dog)}
                      >
                        Yes, delete {name} and its photos
                      </button>
                      <button
                        type="button"
                        className="button button--quiet button--small"
                        onClick={() => {
                          setConfirming(null)
                          focusLater(`dog-${dog.id}-delete`)
                        }}
                      >
                        Keep it
                      </button>
                    </>
                  ) : (
                    <>
                      <Link href={`/find/${dog.id}`} className="text-button">
                        Edit<span className="visually-hidden"> {name}</span>
                      </Link>
                      {dog.status === 'missing' ? (
                        <button
                          type="button"
                          id={`dog-${dog.id}-status`}
                          className="text-button"
                          onClick={() => mark(dog, 'found')}
                        >
                          Mark found<span className="visually-hidden"> {name}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          id={`dog-${dog.id}-status`}
                          className="text-button"
                          onClick={() => mark(dog, 'missing')}
                        >
                          Mark missing again<span className="visually-hidden"> {name}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        id={`dog-${dog.id}-delete`}
                        className="text-button text-button--danger"
                        onClick={() => {
                          setConfirming(dog.id)
                          focusLater(`dog-${dog.id}-confirm`)
                        }}
                      >
                        Delete<span className="visually-hidden"> {name}</span>
                      </button>
                      <Link href={`/dogs/${dog.id}`} className="button button--quiet button--small">
                        Listings<span className="visually-hidden"> for {name}</span>
                        <Icon name="arrowRight" size={16} />
                      </Link>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
