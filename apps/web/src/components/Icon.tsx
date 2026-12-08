// The site's few drawn marks: one weight, square ends, no fills, in the colour of the words
// beside them. Each is decoration: the control it sits in carries the name.
import type { ReactNode } from 'react'

const MARKS = {
  arrowRight: <path d="M4 12h15M13 6l6 6-6 6" />,
  arrowOut: <path d="M7 17 17 7M9 7h8v8" />,
  calendar: <path d="M4 6h16v14H4zM4 10.5h16M8 3v5M16 3v5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5.5l3.5 2" />
    </>
  ),
  chevronLeft: <path d="m14.5 6-6 6 6 6" />,
  chevronRight: <path d="m9.5 6 6 6-6 6" />,
  chevronDown: <path d="m6 9.5 6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  cross: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  /** The four corners of a photo's mount. */
  frame: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  again: <path d="M19 12a7 7 0 1 1-2.05-4.95M19 4v4h-4" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof MARKS

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {MARKS[name]}
    </svg>
  )
}
