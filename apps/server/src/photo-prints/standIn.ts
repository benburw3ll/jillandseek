// A "no picture" stand-in (ADR-0011 point 7): the image a pound shows for a dog it has no photo
// of. It must never get a print, or it would be the closest photo to every dog that has none and
// to every dark or blurred one. The sweep knows it three ways, and the first two need no read:
// - its address names it: a file called "No_pic", "noimage", "no-photo" and the like;
// - its address is the first photo of another listing from a source the sweep reads;
// - its bytes are another listing's (in db/prints.ts, once the picture is read).
// Pure: the caller asks the repository whether the address is elsewhere.

/** A file name that says there is no picture: `No_pic_t.jpg`, `noimage.png`, `no-photo-available.jpg`. */
const NAMED_NO_PICTURE = /(^|[_.-])no[_-]?(pic|picture|photo|image|img)s?([_.-]|$)/i

/** Whether a photo address's file name says it holds no picture. */
export function namesNoPicture(url: string): boolean {
  try {
    const file = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
    return NAMED_NO_PICTURE.test(file)
  } catch {
    return false
  }
}
