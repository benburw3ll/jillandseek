# 0011. A small model on this computer sorts listings by how alike the photos are

- Status: Accepted (2026-12-16)
- Date: 2026-12-16
- Deciders: the owner
- Supersedes / Narrows: fills in [0003](0003-privacy.md) point 4 (the derived fingerprint) and adds two runtime dependencies to [0004](0004-stack.md)

Accepted 2026-12-16. Asked that day what should compare photos inside the app, the owner chose a model on this computer: free, no photo leaves it, with a one-time model download and a new dependency (issue #98). The measure came first, and the Decision is no wider than what it showed.

## Context

- In every look so far the photos settled the pair, and breed and colour words did not.
- [0003](0003-privacy.md) point 4 keeps a photo as its source address "plus a derived fingerprint", and left the fingerprint to this decision.
- **Measured on 2026-12-16**, on the owner's computer, outside the repo: given one photo of a dog, is another photo of the same dog near the top of a list? Recall at 1, 5 and 10.

| Test (queries, list size) | Chance | Breed and colour words | DINOv2 small, int8 |
| --- | --- | --- | --- |
| Dog faces, two different sittings (112, 80) | 1.2 / 6.3 / 12.5 | 38.8 / 82.3 / 95.2 | 84.8 / 94.6 / 98.2 |
| Street dogs, whole body, every clip (203, 59) | 1.7 / 8.5 / 16.9 | 7.0 / 23.4 / 43.8 | 28.1 / 58.1 / 73.9 |
| Street dogs, another camera and background (26, 59) | 1.7 / 8.5 / 16.9 | 3.9 / 19.5 / 39.0 | 11.5 / 46.2 / 53.8 |

- The sets are DogFaceNet and Sibetan, both CC BY 4.0. CLIP and SigLIP encoders of a similar size did clearly worse on faces. No re-identification model had a licence and a file that would do.
- **What the measure does not show:** no pair of a family's photo at home and a pound's photo in a kennel was in it. The real case sits between the first row and the last. Dark photos, puppies and solid black dogs were the usual misses.
- A photo takes about 62 ms. Mirrored copies and cropping to the dog gave no clear gain.
- Of 81 Minneapolis listings, 38 carried the same "no picture" image.
- Neither 24PetConnect nor PawBoost lets another page read its pictures, so the comparing runs on the server. PawBoost refused the app's own request, so its pictures stay out of the app's reach ([0010](0010-looks.md) point 8).

## Decision

1. **The word is Photo print:** 384 numbers the model makes from one photo. It is kept with its dog or its listing, and deleted with it.
2. **It sorts, and nothing more.** "Closest photo first" is an order the person picks on a dog's page and for a lost post's candidates. It changes no score, no band and no default order, and the screen says how many photos were compared. It never says two dogs are alike or the same ([0001](0001-purpose.md) point 3). Letting it into the ranking needs a measure on real pairs of a home photo and a pound photo, and a new record.
3. **The model** is `onnx/model_int8.onnx` of `onnx-community/dinov2-small` on Hugging Face (24.4 MB, sha256 `dfce54a839b491f395c516350ebb4a78f947e9170a6beac0f2bc5638e0f09d61`), a conversion of `facebook/dinov2-small`, which is Apache-2.0. The model's own preparation is written into the code: shortest edge 256, centre 224, its mean and spread, the first token, length one.
4. **One command fetches it,** `pnpm photos:setup`, into the data home's `cache/models/`. It refuses a file whose checksum differs. Nothing else ever contacts Hugging Face, and the file is not in the repo.
5. **Without the file the app works fully** and the sort is not offered.
6. **Which photos are read:**
   - the missing dog's own photos, already in the data home;
   - a listing's first photo from a source the sweep is cleared to read, once per listing, through the one fetcher at its pace, at most 20 in one sweep, after the lists are read;
   - a picture the person gives while adding a post, which is turned into a print and dropped.
   - Never a photo from a site that refused the app or was never cleared. The picture itself is never kept.
7. **A photo that repeats across listings** is taken for a "no picture" image and gets no print.
8. **Dependencies:** `onnxruntime-node` (MIT), loaded only when the model file is there and its install script never run, and `jpeg-js` (BSD-3-Clause). A picture that isn't a JPEG gets no print, after the site has redrawn the person's own as a JPEG.
9. **Tests** use a stand-in for the model and made-up pictures. No test needs the file or the network.

## Consequences

- For a dog whose photo the owner drops in, the Minneapolis pound's look-alikes come to the top without reading every card.
- It can't help with a look's posts from PawBoost, which are compared by eye on the contact sheet (#99).
- `onnxruntime-node` takes about 290 MB in `node_modules`, since it ships every platform's files.
- A print can't be turned back into the picture in any practical way, but it is derived from one, so it follows the same deletion lines.
- Each look that ends in a confirmed pair is a chance to measure the real case.

## Alternatives considered

**B. The Claude API compares the two photos.** Likely better at judging one pair. It sends strangers' photos to an outside service and spends the owner's credits, and the cap of 25 calls a day covers few pairs. The owner chose against it.

**C. Let the print move the ranking now.** In the measure, half a share of words beside the photo held up even when the words were wrong. But nothing measured was the real case, and a photo that lifts a wrong dog costs a worried person hope.

**D. Nothing in the app; photos by eye only.** It is what a look does anyway. But the owner's own searches run without a session, against a list the app already reads.
