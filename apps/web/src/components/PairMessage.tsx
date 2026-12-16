import { type Listing, type PairMessage as Message, writePairMessages } from '@jillandseek/core'
import { type KeyboardEvent, useId, useRef, useState } from 'react'
import { Icon } from './Icon.tsx'
import './pair-message.css'

// A pair worth telling someone about comes with a message to copy (#106). "Write a message" opens
// two: one to the family of the lost post, one to whoever has or saw the other dog. Each sits in a
// field to change, with a Copy button and a link to the post it would be sent from. They are
// written on this computer by rule (`writePairMessages` in packages/core): nothing is sent, opened,
// kept or asked of a model, and the person sends a message themselves, from the post.

const NOTE = 'Written here from the two posts. Change anything, copy it, and send it yourself from the post.'

export function PairMessage({
  lost,
  listing,
  reasons,
}: {
  lost: Listing
  listing: Listing
  reasons: readonly string[]
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const written = open ? writePairMessages(lost, listing, reasons) : null
  // A field keeps what was typed in it while its pair stays the same, and starts again for another.
  const pair = `${lost.id}-${listing.id}`
  return (
    <div className="pair-message">
      <p className="pair-message__open">
        <button
          type="button"
          className="button button--quiet button--small"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? 'cross' : 'plus'} size={16} />
          {open ? 'Hide the messages' : 'Write a message'}
        </button>
      </p>
      {written && (
        <section id={panelId} className="pair-message__panel" aria-label="Messages to copy">
          <p className="pair-message__note">{NOTE}</p>
          <MessageField key={`${pair}-family`} message={written.family} />
          <MessageField key={`${pair}-other`} message={written.other} />
        </section>
      )}
    </div>
  )
}

/**
 * Keys typed in a message stay in it, so an arrow key moves the caret and not the contact sheet's
 * viewer around it. Escape and Tab still reach the viewer, to close it and to keep focus in it.
 */
function keepKeys(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation()
}

type Copied = 'yes' | 'no' | null

function MessageField({ message }: { message: Message }) {
  const [text, setText] = useState(message.text)
  const [copied, setCopied] = useState<Copied>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const fieldId = useId()
  const statusId = useId()
  const copy = async () => {
    try {
      if (navigator.clipboard === undefined) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      setCopied('yes')
    } catch {
      // Without the clipboard the words are left selected, for the person to copy.
      area.current?.focus()
      area.current?.select()
      setCopied('no')
    }
  }
  return (
    <div className="pair-message__one">
      <div className="field">
        <label htmlFor={fieldId}>{message.label}</label>
        <textarea
          id={fieldId}
          ref={area}
          value={text}
          rows={5}
          maxLength={2000}
          spellCheck
          aria-describedby={statusId}
          onKeyDown={keepKeys}
          onChange={(e) => {
            setText(e.target.value)
            setCopied(null)
          }}
        />
      </div>
      <div className="pair-message__tools">
        <button
          type="button"
          className="button button--small"
          aria-label={`Copy ${message.label.replace(/^To /, 'the message to ')}`}
          onClick={copy}
        >
          {copied === 'yes' && <Icon name="check" size={16} />}
          Copy
        </button>
        <a
          className="pair-message__link"
          href={message.url}
          rel="noreferrer noopener"
          target="_blank"
          referrerPolicy="no-referrer"
        >
          {message.linkWords}
          <span className="visually-hidden"> (opens in a new tab)</span>
          <Icon name="arrowOut" size={16} />
        </a>
        <p id={statusId} className="pair-message__status" role="status">
          {copied === 'yes'
            ? 'Copied. Paste it into a message from the post.'
            : copied === 'no'
              ? "This browser wouldn't copy it. The words are selected: copy them yourself."
              : ''}
        </p>
      </div>
    </div>
  )
}
