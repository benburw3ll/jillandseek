# A look's file

A look ([ADR-0010](adr/0010-looks.md)) writes what it saw as a file of saved posts ([ADR-0009](adr/0009-saved-posts.md)), one JSON object per line, and `pnpm posts:save <file>` sends it to the running app. A line the app refuses is named by its number with each refused field and the shape that field wants. This is that shape, the one `FIELD_SHAPES` in `packages/core/src/paste/post.ts` says.

## The post's identity

- `link` is the post: the post's own page, or the page it was seen on. Tracking parameters and the part after `#` are left out, so a shared link and a plain one are the same post.
- `key` tells posts apart only when one page holds several. A post with a key and one without at the same link are one post while the link holds one post; two keys at one link are two posts. Keep a post's key the same from one look to the next.
- A post whose link a list the app reads already holds goes into that listing (the save counts it `merged`), unless the link holds several posts. Where the list's own card names no colour or no breed, the listing takes the post's `color` and `breed`, and where it doesn't say how the dog came in, a post of kind `shelter-stray` makes the listing one. A card that says its own is believed over the post.
- `sameAs` names an older record of the same dog: its key, its link, or its link with the key after a `#`. It is linked once that record is held, whatever the order of the file. A key is a page's own, so a key that posts on two pages carry names neither, and a link several posts share names none: name such a post by its link and key.

## What each field takes

Write `null`, or leave the field out, for anything not known. Never write `unknown`, `none` or `no date` in a field that wants a day, a link or one of a few words: the whole line is refused.

| Field | Shape |
| --- | --- |
| `link` | a web address that starts with `https://` or `http://`, at most 2,000 characters. Required |
| `key` | words, 1 to 60 characters |
| `kind` | one of `lost`, `found`, `shelter-stray`, `sighting` or `unknown` |
| `status` | one of `open`, `reunited` or `unknown` |
| `date` | the day the dog was lost, found or seen, as `YYYY-MM-DD`; `""` when the post says no day at all |
| `posted` | the day the post went up, as `YYYY-MM-DD`, when it differs from `date` |
| `photoUrl` | the photo's own address, `https://`, or `null` for a site that refused the app |
| `sameAs` | the key, the link, or the link and key (`<link>#<key>`) of the older record, at most 2,000 characters |
| `site`, `town`, `zip`, `place`, `name`, `breed`, `color`, `sex`, `size`, `age`, `marks`, `photo`, `holder`, `extra` | words, at most 100, 100, 20, 400, 100, 300, 300, 40, 40, 60, 2,000, 4,000, 500 and 10,000 characters |

A day said in words ("last Tuesday", "Dec 3") stays in `extra` as the post wrote it, with `date` and `posted` left out: the app then reads a day from the words when it can. An unknown day never lowers a match.
