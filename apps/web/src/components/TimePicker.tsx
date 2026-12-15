import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { parseTime, timeChoices, timeWords } from './days.ts'
import { Icon } from './Icon.tsx'

// The time field: type a time ("5:30 pm", "530p", "17:30") or pick a half hour from the site's
// own list, in place of the browser's time field. Like the town field it follows the ARIA
// combobox pattern: the field keeps the focus, the arrow keys move through the list, Enter picks
// and Escape closes.

export function TimePicker({
  id,
  value,
  onChange,
  describedBy,
  invalid,
  onUnread,
}: {
  id: string
  /** The time as `HH:MM` on the 24-hour clock, or '' for none. */
  value: string
  onChange: (time: string) => void
  describedBy?: string
  invalid?: boolean
  /**
   * Told whether what is typed fails to read as a time. The field holds '' both when it is empty
   * and when what is typed is not a time, and only this tells the two apart.
   */
  onUnread?: (unread: boolean) => void
}) {
  const listId = useId()
  const problemId = useId()
  const list = useRef<HTMLDivElement>(null)
  // What is being typed. Null when the field just shows the time it holds.
  const [typed, setTyped] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [focused, setFocused] = useState(false)

  const text = typed ?? (value === '' ? '' : timeWords(value))
  // While the field only shows its time, the list is every half hour.
  const choices = timeChoices(typed ?? '')
  const showing = open && choices.length > 0
  const unread = !focused && typed !== null && typed.trim() !== '' && parseTime(typed) === null

  // The whole day's list opens near the time held, or near eight in the morning.
  useEffect(() => {
    if (!showing || typed !== null) return
    const near = Math.max(
      0,
      choices.indexOf(value === '' ? '08:00' : `${value.slice(0, 3)}${value.slice(3) < '30' ? '00' : '30'}`),
    )
    const option = list.current?.children[near]
    if (option instanceof HTMLElement && list.current) list.current.scrollTop = option.offsetTop - 4
  }, [showing, typed, value, choices])

  // The option the arrow keys are on stays in view.
  useEffect(() => {
    if (!showing || active < 0) return
    const option = list.current?.children[active]
    if (!(option instanceof HTMLElement) || !list.current) return
    const { scrollTop, clientHeight } = list.current
    if (option.offsetTop < scrollTop) list.current.scrollTop = option.offsetTop - 4
    else if (option.offsetTop + option.offsetHeight > scrollTop + clientHeight)
      list.current.scrollTop = option.offsetTop + option.offsetHeight - clientHeight + 4
  }, [showing, active])

  const pick = (time: string) => {
    onChange(time)
    onUnread?.(false)
    setTyped(null)
    setOpen(false)
    setActive(-1)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (choices.length === 0) return
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      if (!showing || active < 0) {
        // The first press lands on the time held, or on the first choice.
        const held = choices.indexOf(value)
        setOpen(true)
        setActive(held >= 0 ? held : step === 1 ? 0 : choices.length - 1)
      } else setActive((active + step + choices.length) % choices.length)
    } else if (e.key === 'Enter' && showing && active >= 0) {
      // Enter picks the time; it does not send the form while the list is open.
      e.preventDefault()
      pick(choices[active] ?? value)
    } else if (e.key === 'Escape' && showing) {
      e.preventDefault()
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div className="picker">
      <div className="picker__field">
        <Icon name="clock" />
        <input
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showing}
          aria-controls={listId}
          aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={invalid || unread || undefined}
          aria-describedby={[describedBy, unread && problemId].filter(Boolean).join(' ') || undefined}
          value={text}
          onChange={(e) => {
            setTyped(e.target.value)
            // A time is held as soon as what is typed reads as one, and not before.
            const read = parseTime(e.target.value)
            onChange(read ?? '')
            onUnread?.(e.target.value.trim() !== '' && read === null)
            setOpen(document.activeElement === e.target)
            setActive(-1)
          }}
          onFocus={() => {
            setFocused(true)
            setOpen(true)
          }}
          onBlur={() => {
            setFocused(false)
            setOpen(false)
            setActive(-1)
            // What reads as a time is shown the one way; what doesn't stays, to be fixed.
            if (typed !== null && (typed.trim() === '' || parseTime(typed) !== null)) setTyped(null)
          }}
          onKeyDown={onKeyDown}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div id={listId} ref={list} className="popover options" role="listbox" aria-label="Times" hidden={!showing}>
        {showing &&
          choices.map((time, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps the focus and handles the keys for the list.
            <div
              key={time}
              id={`${listId}-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              className={`option${i === active ? ' option--active' : ''}${time === value ? ' option--held' : ''}`}
              // The press must not take the focus from the field before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(time)}
            >
              {timeWords(time)}
            </div>
          ))}
      </div>
      {unread && (
        <p id={problemId} className="field__problem">
          That does not read as a time. Type one like 5:30 PM, or pick one from the list.
        </p>
      )}
    </div>
  )
}
