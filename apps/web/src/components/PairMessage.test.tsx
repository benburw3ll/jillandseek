import type { Listing } from '@jillandseek/core'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PairMessage } from './PairMessage.tsx'

// A pair's messages to copy (#106). Both posts are made up, on reserved example domains.

function post(over: Partial<Listing>): Listing {
  return {
    id: 2,
    sourceId: 'saved-posts',
    sourceKey: 'https://board.example/posts/f-2',
    url: 'https://board.example/posts/f-2',
    kind: 'found',
    species: 'dog',
    postedAt: '2026-03-08T18:00:00.000Z',
    placeText: 'Elm St and 3rd Ave',
    town: null,
    county: null,
    lat: null,
    lon: null,
    placePrecision: 'unknown',
    traits: { breeds: ['boxer'], colors: ['tan'], size: 'medium', sex: 'male', age: 'young' },
    text: null,
    photoUrls: ['https://board.example/f-2.jpg'],
    contact: null,
    firstSeenAt: '2026-03-08T19:00:00.000Z',
    lastSeenAt: '2026-03-08T19:00:00.000Z',
    goneAt: null,
    ...over,
  }
}

const lost = post({
  id: 1,
  url: 'https://board.example/posts/l-1',
  kind: 'lost',
  postedAt: '2026-03-02T18:00:00.000Z',
  text: 'Young tan boxer with a white chest.',
})
const found = post({})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'clipboard')
})

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Write a message' }))

describe('PairMessage', () => {
  it('opens a message to each side, in fields to change, with a link to the post it would be sent from', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    render(<PairMessage lost={lost} listing={found} reasons={[]} />)
    expect(screen.queryByRole('textbox')).toBeNull()
    open()
    const panel = screen.getByRole('region', { name: 'Messages to copy' })
    const family = within(panel).getByRole('textbox', { name: 'To the family' }) as HTMLTextAreaElement
    const finder = within(panel).getByRole('textbox', { name: 'To the finder' }) as HTMLTextAreaElement
    expect(family.value).toMatch(/^Hi, I'm a volunteer who compares lost and found posts\. /)
    expect(family.value).toContain('https://board.example/posts/f-2')
    expect(finder.value).toContain('whether he has any white on his chest or toes?')
    const link = within(panel).getByRole('link', { name: /Open the lost post/ })
    expect(link.getAttribute('href')).toBe('https://board.example/posts/l-1')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noreferrer')
    expect(
      within(panel)
        .getByRole('link', { name: /Open the found post/ })
        .getAttribute('href'),
    ).toBe('https://board.example/posts/f-2')
    // Written here: nothing is asked of the server or anyone else.
    expect(fetch).not.toHaveBeenCalled()
  })

  it('copies the edited words, not the written ones, and says so', async () => {
    const writeText = vi.fn(async (_: string) => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<PairMessage lost={lost} listing={found} reasons={[]} />)
    open()
    const finder = screen.getByRole('textbox', { name: 'To the finder' })
    fireEvent.change(finder, { target: { value: 'Hi, is he still with you? A made-up edit.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Copy the message to the finder' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Hi, is he still with you? A made-up edit.'))
    const status = document.getElementById(finder.getAttribute('aria-describedby') ?? '')
    expect(status?.textContent).toBe('Copied. Paste it into a message from the post.')
    // The family's message is untouched by the other's edit.
    expect((screen.getByRole('textbox', { name: 'To the family' }) as HTMLTextAreaElement).value).toContain(
      "I can't be sure from the photos",
    )
  })

  it('without a clipboard leaves the words selected and says so, and keeps arrow keys in the field', async () => {
    const outer = vi.fn()
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: stands in for the contact sheet's viewer, which moves on arrow keys
      <div onKeyDown={outer}>
        <PairMessage lost={lost} listing={found} reasons={[]} />
      </div>,
    )
    open()
    const family = screen.getByRole('textbox', { name: 'To the family' }) as HTMLTextAreaElement
    fireEvent.keyDown(family, { key: 'ArrowLeft' })
    expect(outer).not.toHaveBeenCalled()
    fireEvent.keyDown(family, { key: 'Escape' })
    expect(outer).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Copy the message to the family' }))
    await waitFor(() =>
      expect(document.getElementById(family.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
        "This browser wouldn't copy it. The words are selected: copy them yourself.",
      ),
    )
    expect(family.selectionEnd - family.selectionStart).toBe(family.value.length)
  })
})
