import { PHOTO_TYPES } from '@jillandseek/core'
import { useEffect, useState } from 'react'
import { fetchPhotoPrintsReady, givePostPicture } from '../api/photoPrints.ts'
import { PhotoDrop } from '../components/PhotoDrop.tsx'

// The post's picture on Add a post (ADR-0011 point 6): dropped, chosen, or pasted with Ctrl+V (a
// photo copied off a site, or a screenshot). Once the post is saved, the site redraws it as a JPEG
// and the server reads it into the post's photo print. Only the print is kept: the picture is
// never stored and goes nowhere else. The field shows only when the photo model is set up.

/** A pasted picture is redrawn smaller before it is sent, so it may be larger than a dropped one. */
const MAX_PASTED_BYTES = 25 * 1024 * 1024

/** What became of the picture, for the saved note. */
export type PictureResult = 'made' | 'not-read' | 'off' | 'not-used'

export const PICTURE_WORDS: Record<PictureResult, string> = {
  made: 'Its picture was read into a photo print, kept to sort listings by the closest photo. The picture itself was not kept.',
  'not-read': 'Its picture could not be read, so it has no photo print. The picture was not kept.',
  off: 'The photo model is not set up, so its picture was not used. The picture was not kept.',
  'not-used': 'A list Jill and Seek reads holds this post with its own photo, so your picture was not used or kept.',
}

/** Whether the photo model is set up, asked once when the screen opens. */
export function usePhotoPrintsReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    fetchPhotoPrintsReady(abort.signal).then(
      (r) => abort.signal.aborted || setReady(r),
      () => undefined,
    )
    return () => abort.abort()
  }, [])
  return ready
}

/** The first picture on the clipboard, from its files or its items. */
function pastedImage(data: DataTransfer | null): File | null {
  if (data === null) return null
  const fromFiles = [...(data.files ?? [])].find((f) => f.type.startsWith('image/'))
  if (fromFiles !== undefined) return fromFiles
  for (const item of [...(data.items ?? [])]) {
    if (item.kind === 'file' && item.type.startsWith('image/')) return item.getAsFile()
  }
  return null
}

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && target.type !== 'file') ||
  (target instanceof HTMLElement && target.isContentEditable)

/**
 * Takes a picture pasted anywhere on the page while `active`. Words pasted into a text box stay
 * words: a picture is taken there only when the clipboard holds no text.
 */
export function usePastedPicture(active: boolean, take: (file: File) => void, say: (note: string) => void) {
  useEffect(() => {
    if (!active) return
    const onPaste = (e: ClipboardEvent) => {
      const image = pastedImage(e.clipboardData)
      if (image === null) return
      if (isTextField(e.target) && [...(e.clipboardData?.types ?? [])].includes('text/plain')) return
      e.preventDefault()
      if (!Object.hasOwn(PHOTO_TYPES, image.type)) {
        say('That picture is not a JPEG, PNG or WebP. Copy the photo itself, or take a screenshot of it.')
      } else if (image.size > MAX_PASTED_BYTES) {
        say('That picture is too large. Take a screenshot of the photo instead.')
      } else {
        take(image)
        say('Picture pasted. It is read once the post is saved.')
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [active, take, say])
}

/** The field: the drop area, how to paste, and what is kept. */
export function PostPictureField({
  picture,
  onChange,
  note,
}: {
  picture: File | null
  onChange: (file: File | null) => void
  note: string
}) {
  return (
    <div className="field add-post__picture">
      <PhotoDrop id="post-picture" file={picture} onChange={onChange} noteId="post-picture-note">
        <p id="post-picture-note" className="field__hint">
          Or copy the post's photo, or take a screenshot of it, and press Ctrl+V on this page. Only its photo print is
          kept: numbers made on this computer to sort listings by the closest photo. The picture itself is not saved,
          and it is never sent to another site.
        </p>
        <p className="read-note" role="status">
          {note}
        </p>
      </PhotoDrop>
    </div>
  )
}

/** Reads the picture into the saved post's print; never throws. */
export async function printPostPicture(id: number, picture: Blob): Promise<PictureResult> {
  try {
    const outcome = await givePostPicture(id, picture)
    return outcome === 'made' ? 'made' : outcome === 'off' ? 'off' : 'not-read'
  } catch {
    return 'not-read'
  }
}
