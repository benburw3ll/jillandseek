import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderAt } from '../test/render.tsx'

// The picture on Add a post (ADR-0011): a made-up post on an example site and a made-up picture.

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

function fakeApi(ready: boolean) {
  const sent: { route: string; type: string | null }[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${String(input)}`
    sent.push({ route, type: new Headers(init?.headers).get('content-type') })
    if (route === 'GET /api/photo-prints') return json({ ready })
    if (route === 'POST /api/posts') {
      return json({
        results: [
          { outcome: 'saved', id: 5, code: null, fields: [], kind: 'found', pairs: 0, sameAs: null, matches: [] },
        ],
        counts: { saved: 1, updated: 0, unchanged: 0, refused: 0 },
        searched: true,
      })
    }
    if (route === 'POST /api/photo-prints/posts/5') return json({ outcome: 'made' })
    return new Response('{"error":{"code":"not-found"}}', { status: 404 })
  })
  return sent
}

const picture = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], 'image.png', { type: 'image/png' })

describe('the picture on Add a post', () => {
  it('takes a pasted screenshot, reads it into the print after the save, and says only the print is kept', async () => {
    const sent = fakeApi(true)
    renderAt('/lost-posts/add')
    await screen.findByText(/press Ctrl\+V on this page/)
    // The page listens for a paste from an effect, just after its words are drawn.
    await act(async () => {})
    expect(screen.getByText(/Only its photo print is kept/)).toBeTruthy()

    fireEvent.paste(window, { clipboardData: { files: [picture()], items: [], types: ['Files'] } })
    expect(await screen.findByText('Picture pasted. It is read once the post is saved.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText("The post's words"), { target: { value: 'Found a teal dog in Quuxville.' } })
    fireEvent.change(screen.getByLabelText('Link to the post'), {
      target: { value: 'https://board.example.org/found/5' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save and search' }))
    expect(await screen.findByText(/Its picture was read into a photo print/)).toBeTruthy()
    expect(screen.getByText(/The picture itself was not kept/)).toBeTruthy()
    const routes = sent.map((s) => s.route)
    expect(routes.indexOf('POST /api/photo-prints/posts/5')).toBeGreaterThan(routes.indexOf('POST /api/posts'))
  })

  it('leaves words pasted into a text box as words', async () => {
    fakeApi(true)
    renderAt('/lost-posts/add')
    await screen.findByText(/press Ctrl\+V on this page/)
    // The page listens for a paste from an effect, just after its words are drawn.
    await act(async () => {})
    const words = screen.getByLabelText("The post's words")
    fireEvent.paste(words, { clipboardData: { files: [picture()], items: [], types: ['text/plain', 'Files'] } })
    expect(screen.queryByText('Picture pasted. It is read once the post is saved.')).toBeNull()
  })

  it('has no picture field without the photo model', async () => {
    const sent = fakeApi(false)
    renderAt('/lost-posts/add')
    await vi.waitFor(() => expect(sent.map((s) => s.route)).toContain('GET /api/photo-prints'))
    expect(screen.queryByText(/press Ctrl\+V on this page/)).toBeNull()
  })
})
