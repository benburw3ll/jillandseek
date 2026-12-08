import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TimePicker } from './TimePicker.tsx'

// The time field and its own list of half hours.

afterEach(cleanup)

function Field({ start = '', onTime }: { start?: string; onTime?: (time: string) => void }) {
  const [time, setTime] = useState(start)
  return (
    <>
      <label htmlFor="at">Time</label>
      <TimePicker
        id="at"
        value={time}
        onChange={(next) => {
          setTime(next)
          onTime?.(next)
        }}
      />
    </>
  )
}

const field = () => screen.getByLabelText('Time') as HTMLInputElement
const options = () => screen.queryAllByRole('option')
const type = (text: string) => fireEvent.change(field(), { target: { value: text } })

describe('the time field', () => {
  it('is a text field with its own list, never the browser’s time field', () => {
    render(<Field start="17:30" />)
    expect(field().getAttribute('type')).toBeNull()
    expect(field().getAttribute('role')).toBe('combobox')
    expect(field().value).toBe('5:30 PM')
    expect(field().getAttribute('aria-expanded')).toBe('false')
    expect(options()).toHaveLength(0)
  })

  it('opens every half hour on focus, and a click picks one', () => {
    const onTime = vi.fn()
    render(<Field onTime={onTime} />)
    fireEvent.focus(field())
    expect(field().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('listbox', { name: 'Times' })).toBeTruthy()
    expect(options()).toHaveLength(48)
    expect(options()[0]?.textContent).toBe('12:00 AM')
    fireEvent.click(screen.getByRole('option', { name: '6:30 AM' }))
    expect(onTime).toHaveBeenLastCalledWith('06:30')
    expect(field().value).toBe('6:30 AM')
    expect(field().getAttribute('aria-expanded')).toBe('false')
  })

  it('holds a time as soon as what is typed reads as one, and shows it the one way after', () => {
    const onTime = vi.fn()
    render(<Field onTime={onTime} />)
    fireEvent.focus(field())
    type('5:1')
    expect(onTime).toHaveBeenLastCalledWith('')
    type('5:15 pm')
    expect(onTime).toHaveBeenLastCalledWith('17:15')
    expect(field().value).toBe('5:15 pm')
    fireEvent.blur(field())
    expect(field().value).toBe('5:15 PM')
    expect(screen.queryByText(/does not read as a time/)).toBeNull()
  })

  it('narrows the list to what is typed', () => {
    render(<Field />)
    fireEvent.focus(field())
    field().focus()
    type('5p')
    expect(options().map((o) => o.textContent)).toEqual(['5:00 PM', '5:30 PM'])
  })

  it('moves through the list with the arrow keys, picks with Enter and closes with Escape', () => {
    const onTime = vi.fn()
    render(<Field onTime={onTime} />)
    field().focus()
    fireEvent.focus(field())
    type('5p')
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(field().getAttribute('aria-activedescendant')).toBe(options()[0]?.id)
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(options()[1]?.getAttribute('aria-selected')).toBe('true')
    // The list wraps.
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(options()[0]?.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    const enter = fireEvent.keyDown(field(), { key: 'Enter' })
    // Enter picked the time; it did not send the form.
    expect(enter).toBe(false)
    expect(onTime).toHaveBeenLastCalledWith('17:30')
    expect(field().value).toBe('5:30 PM')

    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(field().getAttribute('aria-expanded')).toBe('true')
    // The first press lands on the time held.
    expect(screen.getByRole('option', { name: '5:30 PM' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(field().getAttribute('aria-expanded')).toBe('false')
    expect(field().value).toBe('5:30 PM')
  })

  it('leaves Enter alone while the list is closed, so the form is sent', () => {
    render(<Field start="06:00" />)
    expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(true)
  })

  it('says so, once the field is left, when what was typed is not a time', () => {
    const onTime = vi.fn()
    render(<Field start="06:00" onTime={onTime} />)
    fireEvent.focus(field())
    type('soonish')
    expect(onTime).toHaveBeenLastCalledWith('')
    // Not while still typing.
    expect(screen.queryByText(/does not read as a time/)).toBeNull()
    fireEvent.blur(field())
    const problem = screen.getByText('That does not read as a time. Type one like 5:30 PM, or pick one from the list.')
    expect(field().getAttribute('aria-invalid')).toBe('true')
    expect(field().getAttribute('aria-describedby')).toBe(problem.id)
    // What was typed stays, to be fixed.
    expect(field().value).toBe('soonish')
    fireEvent.focus(field())
    type('6am')
    fireEvent.blur(field())
    expect(screen.queryByText(/does not read as a time/)).toBeNull()
    expect(field().value).toBe('6:00 AM')
  })

  it('empties when the field is cleared', () => {
    const onTime = vi.fn()
    render(<Field start="06:00" onTime={onTime} />)
    fireEvent.focus(field())
    type('')
    fireEvent.blur(field())
    expect(onTime).toHaveBeenLastCalledWith('')
    expect(field().value).toBe('')
    expect(field().getAttribute('aria-invalid')).toBeNull()
  })
})
