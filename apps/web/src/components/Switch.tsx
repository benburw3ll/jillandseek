// An on-or-off choice, drawn as a switch in place of the browser's tick box. It is a real
// checkbox underneath, so its label names it, Space flips it and a screen reader says its state.
import type { ReactNode } from 'react'

export function Switch({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        role="switch"
        className="switch__input"
        checked={checked}
        aria-checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <span className="switch__track" aria-hidden="true">
        <span className="switch__thumb" />
      </span>
      <span className="switch__text">{children}</span>
    </label>
  )
}
