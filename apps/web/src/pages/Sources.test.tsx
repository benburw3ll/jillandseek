import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeApi, renderAt, source } from '../test/render.tsx'

// All sources and sweeps are made up.

const COUNTIES = ['Quuxton County', 'Blorpville County', 'Snarfburg County', 'Gribbleton County']

/** A made-up registry of `n` sources: three read automatically, forty captured, the rest links. */
function madeUpRegistry(n: number, extra: (i: number) => Record<string, unknown> = () => ({})) {
  return Array.from({ length: n }, (_, i) => {
    const access = i < 3 ? 'automatic' : i < 43 ? 'capture' : 'link'
    return {
      ...source,
      id: `made-up-${i}`,
      name: `Made-up source ${i}`,
      url: `https://source-${i}.example.com/`,
      region: COUNTIES[i % COUNTIES.length],
      access,
      ...(access === 'automatic' ? { collector: `made-up-${i}`, checkedOn: '2026-01-01', checkNote: 'Made up.' } : {}),
      ...extra(i),
    }
  })
}

/** The rows the page draws, read from the DOM: a role query over hundreds of rows is slow. */
const bodyRows = (root: ParentNode = document) => [...root.querySelectorAll('tbody tr')]
const fold = (name: RegExp) => screen.getByRole('button', { name })

describe('Sources', () => {
  it('shows its empty state when the API returns nothing', async () => {
    const urls = fakeApi({ '/api/sources': { items: [] } })
    renderAt('/sources')
    expect(await screen.findByText('No sources yet.')).toBeTruthy()
    expect(urls).toContain('/api/sources')
  })

  it('shows the coverage counts and each source with last read, status and listing count', async () => {
    fakeApi({
      '/api/sources': {
        items: [
          source,
          {
            ...source,
            id: 'quux-pound',
            name: 'Quux Pound',
            access: 'automatic',
            collector: 'quux-strays',
            checkedOn: '2026-01-01',
            checkNote: 'Made up.',
            lastReadAt: '2026-01-10T12:00:00.000Z',
          },
          {
            ...source,
            id: 'blorp-portal',
            name: 'Blorp Portal',
            access: 'automatic',
            collector: 'blorp',
            checkedOn: '2026-01-01',
            checkNote: 'Made up.',
            status: 'blocked',
            blockedAt: '2026-01-10T12:00:00.000Z',
            blockedReason: 'http-429',
          },
        ],
        listingCounts: { 'quux-pound': 7 },
      },
      '/api/sweeps': { items: [] },
    })
    renderAt('/sources')
    const coverage = await screen.findByLabelText('Coverage')
    const count = (label: string) => within(coverage).getByText(label).nextElementSibling?.textContent
    expect(count('Sources')).toBe('3')
    expect(count('Read automatically')).toBe('2')
    expect(count('Blocked')).toBe('1')
    const quux = screen.getByRole('link', { name: /Quux Pound/ }).closest('tr') as HTMLElement
    expect(within(quux).getByText('2026-01-10 12:00 UTC')).toBeTruthy()
    expect(within(quux).getByText('7')).toBeTruthy()
    expect(screen.getByText(/Blocked: the site asked us to slow down/)).toBeTruthy()
    expect(screen.getByText('Link only')).toBeTruthy()
    fireEvent.click(fold(/Link only/))
    expect(screen.getByRole('link', { name: /Zorbulon County Shelter/ }).getAttribute('href')).toBe(
      'https://shelter.example.com/',
    )
  })

  it('says so when the API answers a shape it does not know', async () => {
    fakeApi({ '/api/sources': { items: [{ id: 'zorbulon' }] } })
    renderAt('/sources')
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
  })

  it('shows "Clear the block" only beside a blocked source, and asks once before clearing it (#35)', async () => {
    const blocked = {
      ...source,
      id: 'blorp-portal',
      name: 'Blorp Portal',
      access: 'automatic',
      collector: 'blorp',
      checkedOn: '2026-01-01',
      checkNote: 'Made up.',
      status: 'blocked',
      blockedAt: '2026-01-10T12:00:00.000Z',
      blockedReason: 'challenge',
    }
    const urls = fakeApi({
      '/api/sources': { items: [source, blocked] },
      '/api/sources/blorp-portal/clear-block': { ...blocked, status: 'active', blockedAt: null, blockedReason: null },
    })
    renderAt('/sources')
    const buttons = await screen.findAllByRole('button', { name: /Clear the block/ })
    expect(buttons).toHaveLength(1)
    const row = buttons[0]?.closest('tr') as HTMLElement
    expect(within(row).getByText('Blorp Portal')).toBeTruthy()
    expect(within(row).getByText(/bot check/)).toBeTruthy()
    expect(within(row).getByText('Blocked since 2026-01-10 12:00 UTC.')).toBeTruthy()
    expect(within(row).getByText(/Check the site's robots rules and terms first/)).toBeTruthy()

    fireEvent.click(buttons[0] as HTMLElement)
    expect(urls).not.toContain('/api/sources/blorp-portal/clear-block')
    fireEvent.click(within(row).getByRole('button', { name: 'Yes, clear the block for Blorp Portal' }))
    await waitFor(() => expect(urls).toContain('/api/sources/blorp-portal/clear-block'))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Clear the block/ })).toBeNull())
    expect(within(row).getByText('Active')).toBeTruthy()
  })

  it('shows the automatic sources of a long list and folds the capture and link groups (#46)', async () => {
    fakeApi({ '/api/sources': { items: madeUpRegistry(400) }, '/api/sweeps': { items: [] } })
    renderAt('/sources')
    const automatic = await screen.findByRole('table', { name: 'Sources read automatically' })
    expect(bodyRows(automatic).map((r) => r.querySelector('th a')?.textContent)).toEqual([
      'Made-up source 0 (opens in a new tab)',
      'Made-up source 1 (opens in a new tab)',
      'Made-up source 2 (opens in a new tab)',
    ])
    expect(fold(/Captured from your browser/).getAttribute('aria-expanded')).toBe('false')
    expect(fold(/Captured from your browser/).textContent).toContain('40')
    expect(fold(/Link only/).getAttribute('aria-expanded')).toBe('false')
    expect(fold(/Link only/).textContent).toContain('357')
    // A folded group draws no row.
    expect(bodyRows()).toHaveLength(3)

    // Opened, the link group is sorted by the place each covers, then by name.
    fireEvent.click(fold(/Link only/))
    expect(fold(/Link only/).getAttribute('aria-expanded')).toBe('true')
    const links = bodyRows(screen.getByRole('table', { name: /only linked to/ }))
    expect(links).toHaveLength(357)
    expect(links[0]?.textContent).toContain('Blorpville County')
    expect(links[0]?.textContent).toContain('Made-up source 45')
    expect(links[1]?.textContent).toContain('Made-up source 49')
    expect(links.at(-1)?.textContent).toContain('Snarfburg County')
    expect(links.at(-1)?.textContent).toContain('Made-up source 398')
  })

  it('shows only the sources whose name, place or notes match as the owner types, opening their groups (#46)', async () => {
    const urls = fakeApi({
      '/api/sources': {
        items: [
          ...madeUpRegistry(400),
          {
            ...source,
            id: 'wibble-watch',
            name: 'Wibble Pound Watch',
            url: 'https://wibble.example.com/',
            access: 'capture',
          },
          { ...source, id: 'gloopford-pound', name: 'Gloopford Dog Pound', url: 'https://gloopford.example.org/' },
          {
            ...source,
            id: 'fizzbin-control',
            name: 'Fizzbin animal control',
            url: 'https://fizzbin.example.net/',
            notes: 'Its strays are held by the Frobnitz Humane Society.',
          },
        ],
      },
      '/api/sweeps': { items: [] },
    })
    renderAt('/sources')
    const field = await screen.findByLabelText('Find a source')
    const asked = urls.length

    // A place: one source in every group covers it.
    fireEvent.change(field, { target: { value: 'snarfburg' } })
    expect(screen.getByText('100 of 403 sources match.')).toBeTruthy()
    expect(fold(/Captured from your browser/).getAttribute('aria-expanded')).toBe('true')
    expect(fold(/Link only/).getAttribute('aria-expanded')).toBe('true')
    const rows = bodyRows()
    expect(rows).toHaveLength(100)
    expect(rows.every((r) => r.textContent?.includes('Snarfburg County'))).toBe(true)

    // Part of a name: the automatic group holds none, so it is not shown.
    fireEvent.change(field, { target: { value: 'POUND' } })
    expect(screen.queryByRole('table', { name: 'Sources read automatically' })).toBeNull()
    expect(bodyRows().map((r) => r.querySelector('a')?.textContent)).toEqual([
      'Wibble Pound Watch (opens in a new tab)',
      'Gloopford Dog Pound (opens in a new tab)',
    ])

    // A word only the notes hold: the notes are shown, so the owner sees why.
    fireEvent.change(field, { target: { value: 'frobnitz' } })
    expect(screen.getByRole('link', { name: /Fizzbin animal control/ })).toBeTruthy()
    expect(screen.getByText('Its strays are held by the Frobnitz Humane Society.')).toBeTruthy()

    fireEvent.change(field, { target: { value: 'nothing like it' } })
    expect(screen.getByText('No source matches “nothing like it”.')).toBeTruthy()
    expect(bodyRows()).toHaveLength(0)

    // Emptied, the page is as it was: the groups folded again.
    fireEvent.change(field, { target: { value: '' } })
    expect(fold(/Captured from your browser/).getAttribute('aria-expanded')).toBe('false')
    expect(fold(/Link only/).getAttribute('aria-expanded')).toBe('false')
    expect(bodyRows()).toHaveLength(3)
    // The filter never asked the server.
    expect(urls).toHaveLength(asked)
  })

  it('shows a blocked source with its "Clear the block" without opening a fold (#46)', async () => {
    const blocked = { status: 'blocked', blockedAt: '2026-01-10T12:00:00.000Z', blockedReason: 'http-403' }
    fakeApi({
      '/api/sources': { items: madeUpRegistry(400, (i) => (i === 1 || i === 20 ? blocked : {})) },
      '/api/sweeps': { items: [] },
    })
    renderAt('/sources')
    expect(await screen.findAllByRole('button', { name: /Clear the block/ })).toHaveLength(2)
    expect(fold(/Captured from your browser/).getAttribute('aria-expanded')).toBe('false')
    const captured = bodyRows(screen.getByRole('table', { name: 'Sources captured from your browser' }))
    expect(captured).toHaveLength(1)
    expect(within(captured[0] as HTMLElement).getByText('Made-up source 20')).toBeTruthy()
    expect(within(captured[0] as HTMLElement).getByRole('button', { name: /^Clear the block/ })).toBeTruthy()
  })

  it('keeps the coverage counts of the whole list while a filter is on (#46)', async () => {
    fakeApi({
      '/api/sources': { items: madeUpRegistry(400, (i) => (i === 7 ? { status: 'retired' } : {})) },
      '/api/sweeps': { items: [] },
    })
    renderAt('/sources')
    const coverage = await screen.findByLabelText('Coverage')
    const counts = () => [...coverage.querySelectorAll('dd')].map((d) => d.textContent)
    expect(counts()).toEqual(['399', '3', '0'])
    fireEvent.change(screen.getByLabelText('Find a source'), { target: { value: 'gribbleton' } })
    expect(screen.getByText(/of 400 sources match/)).toBeTruthy()
    expect(counts()).toEqual(['399', '3', '0'])
  })

  describe('a source’s check (#81)', () => {
    // jsdom drops the space before a visually hidden part of a name; a browser keeps it.
    const CHECK_OF_QUUX = /^The check ?for Quux Portal$/
    const checked = {
      ...source,
      id: 'quux-portal',
      name: 'Quux Portal',
      url: 'https://quux.example.com/',
      checkedOn: '2026-01-05',
      checkNote: 'Robots allow the generic agent. Its terms forbid automated reading without written permission.',
    }

    it('opens a checked source’s row to its check’s day and note, and an unchecked one to "not checked yet"', async () => {
      fakeApi({ '/api/sources': { items: [checked, source] }, '/api/sweeps': { items: [] } })
      renderAt('/sources')
      fireEvent.click(await screen.findByRole('button', { name: /Link only/ }))

      const open = screen.getByRole('button', { name: CHECK_OF_QUUX })
      const panel = document.getElementById(open.getAttribute('aria-controls') ?? '') as HTMLElement
      expect(open.getAttribute('aria-expanded')).toBe('false')
      expect(panel.hidden).toBe(true)
      expect(screen.queryByText(/terms forbid automated reading/)).toBeNull()
      fireEvent.click(open)
      expect(open.getAttribute('aria-expanded')).toBe('true')
      expect(panel.hidden).toBe(false)
      expect(within(panel).getByText('Checked 2026-01-05.')).toBeTruthy()
      expect(within(panel).getByText(checked.checkNote)).toBeTruthy()
      fireEvent.click(open)
      expect(panel.hidden).toBe(true)

      fireEvent.click(screen.getByRole('button', { name: /^The check ?for Zorbulon County Shelter$/ }))
      expect(screen.getByText(/not checked yet/i)).toBeTruthy()
    })

    it('finds a source by a word in its check’s note, and opens the check to show why', async () => {
      fakeApi({ '/api/sources': { items: [...madeUpRegistry(60), checked] }, '/api/sweeps': { items: [] } })
      renderAt('/sources')
      fireEvent.change(await screen.findByLabelText('Find a source'), { target: { value: 'written permission' } })
      expect(screen.getByText('1 of 61 source matches.')).toBeTruthy()
      expect(bodyRows().map((r) => r.querySelector('th a')?.textContent)).toEqual(['Quux Portal (opens in a new tab)'])
      expect(screen.getByRole('button', { name: CHECK_OF_QUUX }).getAttribute('aria-expanded')).toBe('true')
      expect(screen.getByText(checked.checkNote)).toBeTruthy()
    })
  })

  it('starts filtered when a dog’s results link to it with a town to find (#95)', async () => {
    fakeApi({ '/api/sources': { items: madeUpRegistry(400) }, '/api/sweeps': { items: [] } })
    renderAt('/sources?find=Gribbleton%20County')
    const field = (await screen.findByLabelText('Find a source')) as HTMLInputElement
    expect(field.value).toBe('Gribbleton County')
    expect(screen.getByText('100 of 400 sources match.')).toBeTruthy()
  })
})
