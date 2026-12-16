import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { POUNDS, type SourceEntryInput } from '@jillandseek/core'
import { describe, expect, it } from 'vitest'
import { checkRegistry, collectorIds, registryEntries } from '../index.ts'
import { CHECKED_ON, checked20261211, holderNotes } from './checked-2026-12-11.ts'
import { found20261127 } from './found-2026-11-27.ts'

// All entries below are made up, except the real registry's own check.

const automatic: SourceEntryInput = {
  id: 'zorbulon-pound',
  name: 'Zorbulon Pound',
  url: 'https://pound.example.com/strays',
  region: 'Zorbulon County',
  listingKinds: ['shelter-stray'],
  access: 'automatic',
  collector: 'zorbulon-strays',
  checkedOn: '2026-01-10',
  checkNote: 'No robots file; terms allow personal use.',
}

describe('the registry', () => {
  it('validates, with at least 15 sources and each one an access kind', () => {
    expect(checkRegistry(registryEntries, collectorIds)).toEqual([])
    expect(registryEntries.length).toBeGreaterThanOrEqual(15)
    for (const e of registryEntries) expect(['automatic', 'capture', 'link']).toContain(e.access)
  })

  it('names, for every pound a message can give a phone for, a source it holds', () => {
    const ids = new Set(registryEntries.map((e) => e.id))
    expect(POUNDS.flatMap((p) => p.sourceIds).filter((id) => !ids.has(id))).toEqual([])
  })

  it('holds all seven metro counties and the 10 largest other cities, each with access kind and check date', () => {
    const ids = [
      ...['anoka', 'carver', 'dakota', 'hennepin', 'ramsey', 'scott', 'washington'].map((c) => `${c}-county`),
      ...['saint-paul', 'rochester', 'duluth', 'bloomington', 'brooklyn-park', 'plymouth', 'woodbury']
        .concat(['maple-grove', 'blaine', 'lakeville'])
        .map((c) => `${c}-animal-control`),
    ]
    for (const id of ids) {
      const e = registryEntries.find((x) => x.id === id)
      expect(e, id).toBeDefined()
      expect(e?.access, id).toBeDefined()
      expect(e?.checkedOn, id).toMatch(/^2026-[01][0-9]-[0-3][0-9]$/)
      expect(e?.checkNote, id).toBeTruthy()
    }
  })

  it('holds every place the 2026-11-27 research found, each a link or a capture with no check', () => {
    const ids = new Set(registryEntries.map((e) => e.id))
    expect(found20261127.length).toBeGreaterThan(0)
    for (const e of found20261127) {
      expect(ids.has(e.id), e.id).toBe(true)
      expect(['link', 'capture'], e.id).toContain(e.access)
      expect(e.checkedOn ?? null, e.id).toBeNull()
      expect(e.checkNote ?? null, e.id).toBeNull()
      expect(e.collector ?? null, e.id).toBeNull()
    }
  })

  it('lays each check of 2026-12-11 over an entry that exists, and none of them made a source automatic', () => {
    for (const id of [...Object.keys(checked20261211), ...Object.keys(holderNotes)]) {
      expect(
        registryEntries.some((e) => e.id === id),
        id,
      ).toBe(true)
    }
    for (const [id, check] of Object.entries(checked20261211)) {
      const e = registryEntries.find((x) => x.id === id)
      expect(e?.checkedOn, id).toBe(CHECKED_ON)
      expect(e?.checkNote, id).toBe(check.checkNote)
      expect(e?.access, id).toBe('link')
      expect(e?.url.startsWith('https://'), id).toBe(true)
    }
  })

  it('reads every Facebook page or group only by capture', () => {
    const facebook = registryEntries.filter((e) => /(^|\.)facebook\.com$/.test(new URL(e.url).hostname))
    expect(facebook.length).toBeGreaterThan(0)
    for (const e of facebook) expect(e.access, e.id).toBe('capture')
  })

  it('passes a fully checked automatic entry', () => {
    expect(checkRegistry([automatic], ['zorbulon-strays'])).toEqual([])
  })

  it('fails an automatic entry with no check date, no check note or no collector', () => {
    expect(checkRegistry([{ ...automatic, checkedOn: null }], ['zorbulon-strays'])).toEqual([
      { id: 'zorbulon-pound', problem: 'an automatic source needs checkedOn' },
    ])
    expect(checkRegistry([{ ...automatic, checkNote: null }], ['zorbulon-strays'])).toEqual([
      { id: 'zorbulon-pound', problem: 'an automatic source needs checkNote' },
    ])
    expect(checkRegistry([{ ...automatic, collector: 'quux' }], ['zorbulon-strays'])[0]?.problem).toContain(
      'does not exist',
    )
    expect(checkRegistry([{ ...automatic, collector: null }], ['zorbulon-strays']).length).toBeGreaterThan(0)
  })

  it('fails a repeated id and a malformed entry', () => {
    const link = { ...automatic, access: 'link' as const, collector: null }
    expect(checkRegistry([link, link], [])).toEqual([{ id: 'zorbulon-pound', problem: 'the id is listed twice' }])
    expect(checkRegistry([{ ...link, url: 'not a url' }], []).length).toBeGreaterThan(0)
  })

  it('runs as `pnpm sources:check` and passes on the real registry', () => {
    const script = join(import.meta.dirname, '..', '..', 'scripts', 'sources-check.ts')
    const run = spawnSync(process.execPath, [script], { encoding: 'utf8' })
    expect(run.status).toBe(0)
    expect(run.stdout).toContain('sources ok')
  })
})
