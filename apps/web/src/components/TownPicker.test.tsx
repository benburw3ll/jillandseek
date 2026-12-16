import { describe, expect, it } from 'vitest'
import { matchTowns } from './TownPicker.tsx'

// The towns are public Census place names.

describe("the town field's list", () => {
  it("offers Minnesota's towns first, then the ones over its border with their state (#103)", () => {
    expect(matchTowns('clear lake')).toEqual(['Clear Lake', 'Clear Lake, IA', 'Clear Lake, SD', 'Clear Lake, WI'])
    expect(matchTowns('fargo')).toEqual(['Fargo, ND', 'West Fargo, ND'])
    expect(matchTowns('superior')).toEqual(['Superior, IA', 'Superior, WI'])
    expect(matchTowns('')).toEqual([])
  })
})
