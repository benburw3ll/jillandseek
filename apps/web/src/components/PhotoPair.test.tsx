import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PhotoPair, type PhotoSide } from './PhotoPair.tsx'

// Two photos side by side (#93). Every address here is made up, on reserved example domains.

const dog: PhotoSide = {
  label: 'The missing dog',
  urls: ['/api/dogs/7/photos/a.png', '/api/dogs/7/photos/b.png'],
  external: false,
}
const listing: PhotoSide = {
  label: 'This listing',
  urls: [
    'https://shelter.example.com/z-1.jpg',
    'https://shelter.example.com/z-2.jpg',
    'https://shelter.example.com/z-3.jpg',
  ],
  external: true,
  link: 'https://shelter.example.com/animals/Z-1',
}
const NOTE = 'A ranking is not an identification. Go and see any dog that might be yours, in person.'

afterEach(cleanup)

const side = (label: string) => screen.getByText(label, { selector: 'figcaption' }).closest('figure') as HTMLElement

describe('PhotoPair', () => {
  it('draws both photos with their plain labels, the listing’s with no referrer, and the standing note', () => {
    render(<PhotoPair id="pair" sides={[dog, listing]} note={NOTE} />)
    const pair = screen.getByRole('region', { name: 'The two photos side by side' })
    const mine = within(side('The missing dog')).getByRole('img')
    const theirs = within(side('This listing')).getByRole('img')
    expect(mine.getAttribute('src')).toBe('/api/dogs/7/photos/a.png')
    expect(mine.getAttribute('alt')).toBe('The missing dog, photo 1 of 2')
    expect(mine.hasAttribute('referrerpolicy')).toBe(false)
    expect(theirs.getAttribute('src')).toBe('https://shelter.example.com/z-1.jpg')
    expect(theirs.getAttribute('referrerpolicy')).toBe('no-referrer')
    // No filter or tint is set on a photo: its colours are evidence.
    expect(mine.getAttribute('style')).toBeNull()
    expect(within(pair).getByText(NOTE)).toBeTruthy()
  })

  it('steps through each side’s photos on its own, with buttons the keyboard reaches', () => {
    render(<PhotoPair id="pair" sides={[dog, listing]} note={NOTE} />)
    const next = screen.getByRole('button', { name: 'Next photo of this listing' })
    expect(next.tagName).toBe('BUTTON')
    next.focus()
    expect(document.activeElement).toBe(next)
    fireEvent.click(next)
    fireEvent.click(next)
    expect(within(side('This listing')).getByRole('img').getAttribute('src')).toBe(
      'https://shelter.example.com/z-3.jpg',
    )
    expect(within(side('This listing')).getByText('3 of 3')).toBeTruthy()
    // The other side stays where it was.
    expect(within(side('The missing dog')).getByRole('img').getAttribute('src')).toBe('/api/dogs/7/photos/a.png')
    // Past the last photo it comes round to the first, and back again.
    fireEvent.click(next)
    expect(within(side('This listing')).getByText('1 of 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Previous photo of the missing dog' }))
    expect(within(side('The missing dog')).getByRole('img').getAttribute('src')).toBe('/api/dogs/7/photos/b.png')
  })

  it('says so for a side with no photo or a photo that fails, with the original post beside it', () => {
    render(
      <PhotoPair
        id="pair"
        sides={[
          { ...dog, urls: [] },
          { ...listing, urls: ['https://shelter.example.com/gone.jpg'] },
        ]}
        note={NOTE}
      />,
    )
    expect(within(side('The missing dog')).getByText('No photo')).toBeTruthy()
    expect(within(side('The missing dog')).queryByRole('link')).toBeNull()
    const theirs = side('This listing')
    expect(within(theirs).queryByRole('link')).toBeNull()
    fireEvent.error(within(theirs).getByRole('img'))
    expect(within(theirs).queryByRole('img')).toBeNull()
    expect(within(theirs).getByText('This photo could not be loaded')).toBeTruthy()
    const link = within(theirs).getByRole('link', { name: /See the photo in the original post/ })
    expect(link.getAttribute('href')).toBe('https://shelter.example.com/animals/Z-1')
    expect(link.getAttribute('rel')).toBe('noreferrer noopener')
  })
})
