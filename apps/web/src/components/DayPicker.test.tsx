import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DayPicker } from './DayPicker.tsx'
import { addDays, dayOf, longDay, monthTitle, shortDay } from './days.ts'

// The day field and its own calendar. The days are made up, or counted from today.

afterEach(cleanup)

type Extra = Partial<Parameters<typeof DayPicker>[0]>

function Field({ start = '', onDay, ...extra }: { start?: string; onDay?: (day: string) => void } & Extra) {
  const [day, setDay] = useState(start)
  return (
    <>
      <label htmlFor="when" id="when-label">
        Day
      </label>
      <DayPicker
        id="when"
        labelledBy="when-label"
        {...extra}
        value={day}
        onChange={(next) => {
          setDay(next)
          onDay?.(next)
        }}
      />
      <button type="button">Elsewhere</button>
    </>
  )
}

const button = () => screen.getByLabelText('Day')
const calendar = () => screen.getByRole('dialog', { name: 'Choose a day' })
const dayButton = (day: string) => within(calendar()).getByRole('button', { name: longDay(day) })
const press = (key: string, extra: Record<string, unknown> = {}) =>
  fireEvent.keyDown(document.activeElement as Element, { key, ...extra })

describe('the day field', () => {
  it('is a button that says the day it holds, named by its label and that day', () => {
    render(<Field start="2026-01-10" />)
    expect(button().tagName).toBe('BUTTON')
    expect(button().textContent).toBe('Sat, Jan 10, 2026')
    expect(screen.getByRole('button', { name: 'Day Sat, Jan 10, 2026' })).toBe(button())
    expect(button().getAttribute('aria-haspopup')).toBe('dialog')
    expect(button().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog')).toBeNull()
    // Nothing on the page is the browser's own date field.
    expect(document.querySelector('input')).toBeNull()
  })

  it('says its placeholder while it holds no day', () => {
    render(<Field placeholder="Any day" />)
    expect(button().textContent).toBe('Any day')
  })

  it('opens on the held day’s month with the focus on that day, and a click picks a day and closes', () => {
    const onDay = vi.fn()
    render(<Field start="2026-01-10" onDay={onDay} />)
    fireEvent.click(button())
    expect(button().getAttribute('aria-expanded')).toBe('true')
    expect(within(calendar()).getByText('January 2026')).toBeTruthy()
    expect(within(calendar()).getAllByRole('button', { name: /January \d+, 2026$/ })).toHaveLength(31)
    expect(document.activeElement).toBe(dayButton('2026-01-10'))
    expect(dayButton('2026-01-10').getAttribute('aria-pressed')).toBe('true')
    expect(dayButton('2026-01-11').getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(dayButton('2026-01-14'))
    expect(onDay).toHaveBeenCalledWith('2026-01-14')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button().textContent).toBe(shortDay('2026-01-14'))
    expect(document.activeElement).toBe(button())
  })

  it('opens on today when it holds no day, and marks today', () => {
    render(<Field />)
    fireEvent.click(button())
    const today = dayOf(new Date())
    expect(within(calendar()).getByText(monthTitle(today))).toBeTruthy()
    expect(document.activeElement).toBe(dayButton(today))
    expect(dayButton(today).getAttribute('aria-current')).toBe('date')
  })

  it('walks the days with the arrow keys, Home and End, and turns the month with Page Up and Page Down', () => {
    render(<Field start="2026-01-10" />)
    fireEvent.click(button())
    const at = (day: string) => expect(document.activeElement).toBe(dayButton(day))
    press('ArrowRight')
    at('2026-01-11')
    press('ArrowLeft')
    press('ArrowLeft')
    at('2026-01-09')
    press('ArrowDown')
    at('2026-01-16')
    press('ArrowUp')
    at('2026-01-09')
    // 9 January 2026 is a Friday: its week runs from Sunday the 4th to Saturday the 10th.
    press('Home')
    at('2026-01-04')
    press('End')
    at('2026-01-10')
    press('PageDown')
    expect(within(calendar()).getByText('February 2026')).toBeTruthy()
    at('2026-02-10')
    press('PageUp')
    press('PageUp')
    at('2025-12-10')
    press('PageUp', { shiftKey: true })
    at('2024-12-10')
    // Walking off the month's edge turns the page.
    press('PageDown', { shiftKey: true })
    press('PageDown')
    at('2026-01-10')
    for (let i = 0; i < 22; i++) press('ArrowRight')
    at('2026-02-01')
    expect(within(calendar()).getByText('February 2026')).toBeTruthy()
  })

  it('picks the day the keys are on when its button is pressed', () => {
    const onDay = vi.fn()
    render(<Field start="2026-01-10" onDay={onDay} />)
    fireEvent.click(button())
    press('ArrowLeft')
    // Enter on a focused button is the browser's click.
    fireEvent.click(document.activeElement as Element)
    expect(onDay).toHaveBeenCalledWith('2026-01-09')
    expect(button().textContent).toBe(shortDay('2026-01-09'))
  })

  it('opens from the keyboard with the down arrow, and Escape closes it and gives the focus back', () => {
    const onDay = vi.fn()
    render(<Field start="2026-01-10" onDay={onDay} />)
    button().focus()
    fireEvent.keyDown(button(), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(dayButton('2026-01-10'))
    press('ArrowRight')
    press('Escape')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(button())
    expect(onDay).not.toHaveBeenCalled()
    expect(button().textContent).toBe(shortDay('2026-01-10'))
  })

  it('turns the month with its two buttons, keeping the day', () => {
    render(<Field start="2026-01-31" />)
    fireEvent.click(button())
    fireEvent.click(within(calendar()).getByRole('button', { name: 'Previous month' }))
    expect(within(calendar()).getByText('December 2025')).toBeTruthy()
    fireEvent.click(within(calendar()).getByRole('button', { name: 'Next month' }))
    fireEvent.click(within(calendar()).getByRole('button', { name: 'Next month' }))
    // February has no 31st: the calendar lands on its last day.
    expect(within(calendar()).getByText('February 2026')).toBeTruthy()
    expect(dayButton('2026-02-28').getAttribute('tabindex')).toBe('0')
  })

  it('closes on a press outside it, and when the focus leaves it', () => {
    render(<Field start="2026-01-10" />)
    fireEvent.click(button())
    fireEvent.pointerDown(dayButton('2026-01-12'))
    expect(screen.queryByRole('dialog')).not.toBeNull()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(button())
    fireEvent.blur(dayButton('2026-01-10'), { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('with no future days: tomorrow can’t be picked or reached, and next month is closed', () => {
    const onDay = vi.fn()
    render(<Field noFuture onDay={onDay} />)
    const today = dayOf(new Date())
    const tomorrow = addDays(today, 1)
    fireEvent.click(button())
    expect((within(calendar()).getByRole('button', { name: 'Next month' }) as HTMLButtonElement).disabled).toBe(true)
    expect((dayButton(today) as HTMLButtonElement).disabled).toBe(false)
    if (tomorrow.slice(0, 7) === today.slice(0, 7))
      expect((dayButton(tomorrow) as HTMLButtonElement).disabled).toBe(true)
    press('ArrowRight')
    press('ArrowDown')
    press('PageDown')
    expect(document.activeElement).toBe(dayButton(today))
    fireEvent.click(within(calendar()).getByRole('button', { name: 'Previous month' }))
    expect((within(calendar()).getByRole('button', { name: 'Next month' }) as HTMLButtonElement).disabled).toBe(false)
    expect(onDay).not.toHaveBeenCalled()
  })

  it('offers Today and Yesterday when asked, and Clear only while a day is held', () => {
    const onDay = vi.fn()
    render(<Field quick clearable onDay={onDay} />)
    const today = dayOf(new Date())
    fireEvent.click(button())
    expect(within(calendar()).queryByRole('button', { name: 'Clear' })).toBeNull()
    fireEvent.click(within(calendar()).getByRole('button', { name: 'Yesterday' }))
    expect(onDay).toHaveBeenLastCalledWith(addDays(today, -1))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(button())
    fireEvent.click(within(calendar()).getByRole('button', { name: 'Today' }))
    expect(onDay).toHaveBeenLastCalledWith(today)

    fireEvent.click(button())
    fireEvent.click(within(calendar()).getByRole('button', { name: 'Clear' }))
    expect(onDay).toHaveBeenLastCalledWith('')
    expect(button().textContent).toBe('Pick the day')
  })

  it('has no quick buttons unless asked', () => {
    render(<Field start="2026-01-10" />)
    fireEvent.click(button())
    for (const name of ['Today', 'Yesterday', 'Clear'])
      expect(within(calendar()).queryByRole('button', { name })).toBeNull()
  })

  it('carries what describes it and whether it is wrong', () => {
    render(
      <>
        <p id="why">Give the day.</p>
        <Field describedBy="why" invalid />
      </>,
    )
    expect(button().getAttribute('aria-describedby')).toBe('why')
    expect(button().hasAttribute('data-invalid')).toBe(true)
  })
})
