import { MAX_VERDICT_NOTE, type PairVerdict, type Verdict } from '@jillandseek/core'
import { useId, useState } from 'react'
import { Link } from 'wouter'
import { Icon } from '../components/Icon.tsx'
import './verdict.css'

// Verdicts (ADR-0012): what the owner saw when they compared a pair's two dogs. The words say what
// was seen and never that two dogs are the same dog, and a verdict changes no band or reason.

export const VERDICTS = ['not-it', 'maybe', 'likely'] as const satisfies readonly Verdict[]

/** The words each verdict is given and shown in. */
export const VERDICT_WORDS: Record<Verdict, string> = { 'not-it': 'Not this dog', maybe: 'Maybe', likely: 'Likely' }

/** The key that gives each verdict on the contact sheet, in lower case. */
export const VERDICT_KEYS: Record<Verdict, string> = { 'not-it': 'n', maybe: 'm', likely: 'l' }

/** The key that takes a verdict back on the contact sheet. */
export const TAKE_BACK_KEY = 'u'

/** The verdict a key gives, `null` for the take-back key, or undefined for any other key. */
export function verdictOfKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }) {
  if (e.ctrlKey || e.metaKey || e.altKey) return undefined
  const key = e.key.toLowerCase()
  if (key === TAKE_BACK_KEY) return null
  return VERDICTS.find((v) => VERDICT_KEYS[v] === key)
}

/** A verdict as a small plate: its words. */
export function VerdictTag({ verdict }: { verdict: Verdict }) {
  return <span className={`verdict-tag verdict-tag--${verdict}`}>{VERDICT_WORDS[verdict]}</span>
}

/**
 * The three verdicts on one pair, with a short note that goes with the one pressed, and a button
 * that takes it back. The verdict held is pressed, and its note is in the field.
 */
export function VerdictTools({
  id,
  verdict,
  onGive,
  onTakeBack,
  keys = false,
  note: given,
  onNote,
}: {
  /** The group's id: the page sends the focus here. */
  id?: string
  verdict: PairVerdict | null
  onGive: (verdict: Verdict, note: string) => Promise<void>
  onTakeBack: () => Promise<void>
  /** Whether each button says its key, as on the contact sheet. */
  keys?: boolean
  /** The note, when the page keeps it: the contact sheet's keys give a verdict with it. */
  note?: string
  onNote?: (note: string) => void
}) {
  const [own, setOwn] = useState(verdict?.note ?? '')
  const note = given ?? own
  const setNote = onNote ?? setOwn
  const [busy, setBusy] = useState(false)
  const noteId = useId()
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset className="verdict" id={id} tabIndex={-1}>
      <legend className="verdict__legend">What you saw</legend>
      {verdict !== null && (
        <p className="verdict__held">
          <VerdictTag verdict={verdict.verdict} />
          {verdict.note !== '' && <span className="verdict__note-held">{verdict.note}</span>}
        </p>
      )}
      <div className="verdict__buttons">
        {VERDICTS.map((v) => (
          <button
            key={v}
            type="button"
            className={`verdict__button verdict__button--${v}`}
            aria-pressed={verdict?.verdict === v}
            aria-keyshortcuts={keys ? VERDICT_KEYS[v].toUpperCase() : undefined}
            disabled={busy}
            onClick={() => run(() => onGive(v, note))}
          >
            {VERDICT_WORDS[v]}
            {keys && (
              <span className="verdict__key" aria-hidden="true">
                {VERDICT_KEYS[v].toUpperCase()}
              </span>
            )}
          </button>
        ))}
        {verdict !== null && (
          <button type="button" className="text-button" disabled={busy} onClick={() => run(onTakeBack)}>
            <Icon name="again" size={16} />
            Take back
          </button>
        )}
      </div>
      <div className="field verdict__note">
        <label htmlFor={noteId}>
          Note <span className="field__optional">(optional, goes with the verdict pressed)</span>
        </label>
        <input
          id={noteId}
          type="text"
          maxLength={MAX_VERDICT_NOTE}
          value={note}
          placeholder="What decided it: an eye's colour, a white toe"
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </div>
    </fieldset>
  )
}

/** Which page this is, with links to the pages either side, kept in the address with any query `path` has. */
export function Pager({ page, path, label }: { page: { at: number; of: number }; path: string; label: string }) {
  if (page.of <= 1) return null
  const href = (n: number) => (n === 1 ? path : `${path}${path.includes('?') ? '&' : '?'}page=${n}`)
  return (
    <nav className="pager" aria-label={label}>
      {page.at > 1 ? (
        <Link href={href(page.at - 1)} className="button button--quiet button--small">
          <Icon name="chevronLeft" size={16} />
          Previous page
        </Link>
      ) : (
        <span />
      )}
      <span className="pager__where">
        Page {page.at} of {page.of}
      </span>
      {page.at < page.of ? (
        <Link href={href(page.at + 1)} className="button button--quiet button--small">
          Next page
          <Icon name="chevronRight" size={16} />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}

/** Whether someone saw enough in this pair to tell its people: only then is a message offered (#106). */
export function worthTelling(verdict: PairVerdict | null): boolean {
  return verdict?.verdict === 'likely' || verdict?.verdict === 'maybe'
}
