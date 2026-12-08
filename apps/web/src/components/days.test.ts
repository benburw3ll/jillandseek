import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  dateOf,
  dayOf,
  HALF_HOURS,
  isDay,
  longDay,
  monthOf,
  monthTitle,
  parseTime,
  shortDay,
  timeChoices,
  timeWords,
} from './days.ts'

// Days and times as the pickers hold them. Every date here is made up.

describe('days', () => {
  it('turns a day into local noon and back, whatever the time zone', () => {
    expect(dayOf(dateOf('2026-01-10'))).toBe('2026-01-10')
    expect(dateOf('2026-01-10').getHours()).toBe(12)
    expect(dayOf(new Date(2026, 0, 10, 23, 59))).toBe('2026-01-10')
  })

  it('knows a real day from a string that only looks like one', () => {
    expect(isDay('2026-02-28')).toBe(true)
    expect(isDay('2026-02-30')).toBe(false)
    expect(isDay('2026-2-3')).toBe(false)
    expect(isDay('')).toBe(false)
  })

  it('steps by days across a month and a year', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2026-03-10', -7)).toBe('2026-03-03')
  })

  it('steps by months, landing on a shorter month’s last day', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-03-15', -1)).toBe('2026-02-15')
    expect(addMonths('2026-12-08', 1)).toBe('2027-01-08')
    expect(addMonths('2026-05-31', -12)).toBe('2025-05-31')
  })

  it('lays out a month: its days, and the blank cells before the first', () => {
    const february = monthOf('2026-02-14')
    expect(february.days).toHaveLength(28)
    expect(february.days[0]).toBe('2026-02-01')
    expect(february.days.at(-1)).toBe('2026-02-28')
    // 1 February 2026 is a Sunday; 1 January 2026 is a Thursday.
    expect(february.blanks).toBe(0)
    expect(monthOf('2026-01-10').blanks).toBe(4)
    expect(monthOf('2028-02-01').days).toHaveLength(29)
  })

  it('says a day in words', () => {
    expect(shortDay('2026-01-10')).toBe('Sat, Jan 10, 2026')
    expect(longDay('2026-01-10')).toBe('Saturday, January 10, 2026')
    expect(monthTitle('2026-01-10')).toBe('January 2026')
  })
})

describe('times', () => {
  it('says a time on the 12-hour clock', () => {
    expect(timeWords('00:00')).toBe('12:00 AM')
    expect(timeWords('06:05')).toBe('6:05 AM')
    expect(timeWords('12:00')).toBe('12:00 PM')
    expect(timeWords('17:30')).toBe('5:30 PM')
    expect(timeWords('23:59')).toBe('11:59 PM')
  })

  it('reads a time the ways a person types one', () => {
    const read: [string, string][] = [
      ['5pm', '17:00'],
      ['5 PM', '17:00'],
      ['5:30 p', '17:30'],
      ['5.30pm', '17:30'],
      ['530pm', '17:30'],
      ['5:30 p.m.', '17:30'],
      ['12am', '00:00'],
      ['12:15 am', '00:15'],
      ['12pm', '12:00'],
      ['6:00 am', '06:00'],
      ['17:30', '17:30'],
      ['1730', '17:30'],
      ['0:05', '00:05'],
      ['noon', '12:00'],
      [' Midnight ', '00:00'],
    ]
    for (const [typed, time] of read) expect([typed, parseTime(typed)]).toEqual([typed, time])
  })

  it('reads a bare hour on the 24-hour clock, never guessing the afternoon', () => {
    expect(parseTime('5')).toBe('05:00')
    expect(parseTime('17')).toBe('17:00')
  })

  it('gives null for what is not a time', () => {
    for (const typed of ['', 'soon', '25:00', '24', '5:60', '13pm', '0pm', '5:3', '12345', '5 o’clock'])
      expect([typed, parseTime(typed)]).toEqual([typed, null])
  })

  it('offers every half hour when nothing is typed', () => {
    expect(HALF_HOURS).toHaveLength(48)
    expect(HALF_HOURS[0]).toBe('00:00')
    expect(HALF_HOURS.at(-1)).toBe('23:30')
    expect(timeChoices('')).toEqual(HALF_HOURS)
    expect(timeChoices('   ')).toEqual(HALF_HOURS)
  })

  it('narrows to what was typed, with the exact time first', () => {
    // A bare hour could be either half of the day.
    expect(timeChoices('5')).toEqual(['05:00', '17:00', '05:30', '17:30'])
    expect(timeChoices('5p')).toEqual(['17:00', '17:30'])
    expect(timeChoices('5:15 pm')).toEqual(['17:15'])
    expect(timeChoices('1')).toEqual(
      expect.arrayContaining(['01:00', '13:00', '01:30', '10:00', '11:30', '12:00', '12:30']),
    )
    expect(timeChoices('17:30')).toEqual(['17:30'])
    expect(timeChoices('noon')).toEqual(['12:00'])
    expect(timeChoices('soon')).toEqual([])
  })
})
