import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { addDays, addMonths, dateOf, dayOf, longDay, monthOf, monthTitle, shortDay } from './days.ts'
import { Icon } from './Icon.tsx'

// The day field: a button that says the chosen day and opens the site's own calendar, in place
// of the browser's date field. It follows the ARIA date-picker dialog: the button opens it, the
// arrow keys walk the days, Page Up and Page Down turn the month, Enter picks and Escape closes,
// and the focus goes back to the button.

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

export function DayPicker({
  id,
  value,
  onChange,
  labelledBy,
  describedBy,
  invalid,
  placeholder = 'Pick the day',
  noFuture = false,
  quick = false,
  clearable = false,
  align = 'start',
}: {
  id: string
  /** The chosen day as `YYYY-MM-DD`, or '' for none. */
  value: string
  onChange: (day: string) => void
  /** The id of the field's label. The button is named by it and by the day it shows. */
  labelledBy: string
  describedBy?: string
  invalid?: boolean
  placeholder?: string
  /** Days after today can't be picked. */
  noFuture?: boolean
  /** Offers Today and Yesterday under the calendar. */
  quick?: boolean
  /** Offers Clear under the calendar when a day is chosen. */
  clearable?: boolean
  /** Which edge of the button the calendar lines up with. */
  align?: 'start' | 'end'
}) {
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const days = useRef<HTMLDivElement>(null)
  const valueId = useId()
  const dialogId = useId()
  const [open, setOpen] = useState(false)
  // The day the arrow keys are on. The calendar shows that day's month.
  const [at, setAt] = useState('')
  // Set when the keyboard moved `at`, or the calendar has just opened: the focus follows the day.
  const follow = useRef(false)

  const today = dayOf(new Date())
  const last = noFuture ? today : null
  const within = (day: string) => (last !== null && day > last ? last : day)

  const show = () => {
    setAt(within(value === '' ? today : value))
    follow.current = true
    setOpen(true)
  }
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }
  const pick = (day: string) => {
    onChange(day)
    close(true)
  }
  const move = (day: string) => {
    follow.current = true
    setAt(within(day))
  }

  // The focus lands on the day once the calendar has drawn it.
  useEffect(() => {
    if (!open || !follow.current) return
    follow.current = false
    days.current?.querySelector<HTMLButtonElement>(`[data-day="${at}"]`)?.focus()
  }, [open, at])

  // A press anywhere else closes it. (A click on a button does not move the focus in every
  // browser, so the focus alone can't say.)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      return close(true)
    }
    if (!(e.target instanceof HTMLElement) || e.target.dataset.day === undefined) return
    const week = dateOf(at).getDay()
    const next: Record<string, string> = {
      ArrowLeft: addDays(at, -1),
      ArrowRight: addDays(at, 1),
      ArrowUp: addDays(at, -7),
      ArrowDown: addDays(at, 7),
      Home: addDays(at, -week),
      End: addDays(at, 6 - week),
      PageUp: addMonths(at, e.shiftKey ? -12 : -1),
      PageDown: addMonths(at, e.shiftKey ? 12 : 1),
    }
    const to = next[e.key]
    if (to === undefined) return
    e.preventDefault()
    move(to)
  }

  const month = open ? monthOf(at) : null
  const nextMonthStart = open ? addMonths(`${at.slice(0, 8)}01`, 1) : ''
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only watches the focus leave; the button and the days are the controls.
    <div
      className="picker"
      ref={root}
      onBlur={(e) => {
        // Tabbing out of the calendar closes it.
        if (open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        type="button"
        id={id}
        ref={button}
        className={`picker__button${value === '' ? ' picker__button--empty' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-labelledby={`${labelledBy} ${valueId}`}
        aria-describedby={describedBy}
        data-invalid={invalid || undefined}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            show()
          }
        }}
      >
        <Icon name="calendar" />
        <span id={valueId} className="picker__value">
          {value === '' ? placeholder : shortDay(value)}
        </span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open && month !== null && (
        // The keys are handled here, once, for the day buttons inside.
        <div
          id={dialogId}
          className={`popover calendar${align === 'end' ? ' popover--end' : ''}`}
          role="dialog"
          aria-label="Choose a day"
          onKeyDown={onKeyDown}
        >
          <div className="calendar__head">
            <button
              type="button"
              className="calendar__turn"
              aria-label="Previous month"
              onClick={() => setAt(addMonths(at, -1))}
            >
              <Icon name="chevronLeft" size={18} />
            </button>
            <p className="calendar__month" aria-live="polite">
              {monthTitle(at)}
            </p>
            <button
              type="button"
              className="calendar__turn"
              aria-label="Next month"
              disabled={last !== null && nextMonthStart > last}
              onClick={() => setAt(within(addMonths(at, 1)))}
            >
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
          <div className="calendar__week" aria-hidden="true">
            {WEEKDAYS.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="calendar__days" ref={days}>
            {month.days.map((day, i) => (
              <button
                key={day}
                type="button"
                className="calendar__day"
                style={i === 0 ? { gridColumnStart: month.blanks + 1 } : undefined}
                data-day={day}
                tabIndex={day === at ? 0 : -1}
                aria-label={longDay(day)}
                aria-pressed={day === value}
                aria-current={day === today ? 'date' : undefined}
                disabled={last !== null && day > last}
                onClick={() => pick(day)}
              >
                {Number(day.slice(8))}
              </button>
            ))}
          </div>
          {(quick || (clearable && value !== '')) && (
            <div className="calendar__foot">
              {quick && (
                <>
                  <button type="button" className="text-button" onClick={() => pick(today)}>
                    Today
                  </button>
                  <button type="button" className="text-button" onClick={() => pick(addDays(today, -1))}>
                    Yesterday
                  </button>
                </>
              )}
              {clearable && value !== '' && (
                <button type="button" className="text-button" onClick={() => pick('')}>
                  Clear
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
