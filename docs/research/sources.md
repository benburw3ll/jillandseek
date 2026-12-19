# Which Minnesota sources allow automated reading

Research for issue #15, done on 2026-11-26. The registry (`packages/sources/src/registry/entries.ts`) holds each source's access kind, `checkedOn` and `checkNote`; this page sums it up. `pnpm sources:check` keeps the registry honest.

A wider list of places, gathered on 2026-11-27, is in [source-candidates.md](source-candidates.md). 422 of them are in the registry since 2026-12-11, as `link` and `capture` entries: none of them is read. The last section here has the checks of that day.

## How it was checked

- Each site's public `robots.txt` was read once, at human pace (about one request every two seconds), with Jill and Seek's own User-Agent `JillAndSeek/0.1.0 (+https://github.com/benburw3ll/jillandseek)`.
- 24PetConnect's terms of use (the PDF linked from the stray list) were read in full, because its source is the one read automatically (#14).
- Other sites' terms pages were not read in this pass, so no other source is cleared. A source without a terms check stays `link`, whatever its robots file says.
- No account was made, no organization was contacted, no individual listing was opened, and no staff or volunteer is named.
- A 403 or a bot check on the robots file is recorded as the site's "no" (ADR-0002 point 1) and is never worked around.

## Counts by access kind

27 sources in the registry on 2026-11-26.

| Access | Sources |
| --- | --- |
| `automatic` | 1 |
| `capture` | 3 |
| `link` | 23 |

- **Automatic:** Minneapolis Animal Care and Control's stray dogs, on 24PetConnect (#14).
- **Capture:** Facebook groups, Lost Dogs Minnesota (its posts are on Facebook), and Nextdoor. They wait on the owner's capture decision (ADR-0002 point 5).
- **Link:** everything else, including all seven metro counties and the 10 largest other cities.

## What the robots files said

| Source | Robots on 2026-11-26 |
| --- | --- |
| Anoka County | Admin, search and event paths disallowed |
| Carver County | 403: not read |
| Dakota County | No file (404) |
| Hennepin County | Allows everything (old domain redirects) |
| Ramsey County | Search, admin, login, `/sites/`, `.pdf` and `.aspx` disallowed |
| Scott County | 403 with a bot check: not read |
| Washington County | Admin, search and event paths disallowed |
| Saint Paul | Allows the generic agent |
| Rochester | System paths disallowed |
| Duluth | No file (404) |
| Bloomington | Allows the generic agent |
| Brooklyn Park | Event-calendar views disallowed |
| Plymouth | 403: not read |
| Woodbury | 403 with a bot check: not read |
| Maple Grove | Admin, search and event paths disallowed |
| Blaine | Admin, search and event paths disallowed |
| Lakeville | Admin, search and event paths disallowed |
| Animal Humane Society | Allows the generic agent; lost-and-found page 403 |
| PawBoost | Allows everything; pages 403 |
| Petco Love Lost | 403 with a bot check |
| Pet FBI | Allows everything |
| Craigslist Minneapolis | Replies and flags disallowed |
| Reddit | Disallows everything |
| Facebook | Disallows everything |
| Nextdoor | Disallows everything but two paths |
| 24PetConnect | No file (404) |

The 10 largest cities outside Minneapolis are taken from the 2020 census: Saint Paul, Rochester, Duluth, Bloomington, Brooklyn Park, Plymouth, Woodbury, Maple Grove, Blaine and Lakeville.

## Shelter software platforms

| Platform | Robots (on 2026-11-26 unless dated) | Minnesota shelters seen using it |
| --- | --- | --- |
| 24PetConnect | No file; terms allow personal, non-commercial use | Minneapolis Animal Care and Control (its strays, its adoptable dogs and the found and lost reports filed with it). No other Minnesota agency's list was found from its public pages on 2026-12-11; on 2026-12-19 eight more shelters' own pages were found and are read (#31, the last section here). |
| PetHarbor | Disallows everything for the generic agent | None confirmed. Not readable automatically. |
| Shelterluv | Allows everything but `/admin/` | Wadena County Humane Society (its stray list) and Tri-County Humane Society in St. Cloud (its adoption pages, where strays are labelled), both as embeds; Pope County Humane Society (report forms); Scruffy Tails, Redwood Area Animal Shelter and the Humane Society of Freeborn County (adoptables). Terms read on 2026-12-11: they forbid reaching content by means other than the ones Shelterluv provides, so it is not read. Its API needs a key from a shelter's own account; no public feed is documented. |
| Petango (PetPoint's web service, `ws.petango.com`) | No file (404), read on 2026-12-11 | Bloomington's animal shelter (the animals impounded, also for Richfield, Eden Prairie and the airport police), the Humane Society of Otter Tail County, Lakes Area Humane Society, Paws and Claws Humane Society and the Babinski Foundation: each frames or links a list of strays or found animals, and two also a list of lost reports. The list pages carry no terms, but `www.petango.com` redirects to PetPlace, whose terms forbid robots without written permission, so it is not read. The service is a shelter's own export of its list; no public feed is documented. |
| Airtable | Disallows `/embed/` and shared views for every agent, read on 2026-12-11 | Companion Animal Care and Control (the animals in its care, as a shared view in a frame). Not readable automatically. |
| RescueGroups (a shelter's own site, hosted) | The shelter's own file: a crawl delay of 500 seconds, `/email-addresses/` and `/admin/` disallowed | Marshmallow Animal Shelter in Detroit Lakes (its Recent Arrivals list). On 2026-12-11 nothing in its robots file or its platform's terms forbade a read, the list was empty, and no collector was built: the fetcher keeps no crawl delay yet. RescueGroups also has a public API for adoptable animals, which needs a key. |

Which software the county and city programs run was not determined: none of their sites showed a page listing impounded dogs on the landing pages checked, and the research did not open further pages. That is the main gap for the next pass.

## Official feeds and partner programmes

None was found in this pass. No checked source advertised an RSS feed, a JSON API or a partner programme on the pages read. The next pass should look at each platform's own documentation (24PetConnect, Shelterluv, PetHarbor) for an export or partner feed, which ADR-0002 point 4 prefers to reading pages.

## Cleared for a collector

- **24PetConnect, as a platform:** cleared on 2026-11-26 (no robots file, terms allow personal non-commercial use, no bot check). Minneapolis is read by `macc-strays`; a follow-up issue (#31) covers finding the other Minnesota shelters that publish there and reading them with the same parser.

No other source or platform was cleared.

## Checked again on 2026-12-11

A trial run searched for real lost posts and scored them against the swept listings. What it checked, each read once with Jill and Seek's own User-Agent:

- **24PetConnect:** still no robots file (404) and the same terms of use (last revised April 2017). They allow downloading for personal, non-commercial use, ask for written consent before any public or commercial reuse, forbid use that could damage or impair the site, and say nothing against automated reading. They name an acceptable use policy, and the site links none. The list pages answered plain requests with no bot check.
- **Three lists are now read there, all Minneapolis Animal Care and Control's:** the strays (`macc-strays`, every page of the list, where only the first 30 dogs were read before), the dogs residents reported found (`macc-found-by-residents`) and the dogs reported lost (`macc-lost-reports`). The lost list was empty on the day. One reader serves all three (`packages/sources/src/collectors/petconnect.ts`), and a "no" on any of them stops all three.
- **Not read:** the site-wide search for lost and found reports near a ZIP code. It is a script's request, not a page, so it stays outside what the collectors read. Opened once in a browser, outside the collectors, it listed animals from Minneapolis, three Animal Humane Society sites and Bloomington's animal control, which is the lead for #31.
- **Checked and left as links:** PetRadar answered with a bot check, Petkey's terms forbid scraping, and LostFoundPets.us answered but showed about a dozen reports for the whole country, with its terms not read. Each has a registry entry that says so.

The registry now holds 33 sources: 3 `automatic`, 3 `capture` and 27 `link`.

### What the trial found

Every stray still listed was searched for as its owner might word it (the shelter's breed words swapped for an owner's, one age in five a band off). The figures are counts over real listings, and nothing from a listing is kept here.

| | Before | After |
| --- | --- | --- |
| The true listing ranked first | 38 of 59 | 49 of 61 |
| The true listing in the first five | 58 of 59 | 61 of 61 |
| The true listing's band | 48 possible, 11 weak | 60 strong, 1 possible |
| Strays the shelter listed that were read | 30 of 34 | 34 of 34 |

What was wrong: no listing had a place on the map, so distance was never compared; the breed table read no family for 37 of 48 listings; only the first page of the stray list was read, and because that read was never a full one, no stray was ever marked gone. What is still thin: listings carry no colour (#33), and a search still shows about ten other "possible" listings, since a shared town, week, size and sex reach that band on their own.

## The second pass of 2026-12-11

A second run that day put the places of [source-candidates.md](source-candidates.md) into the registry (#52), checked the best candidates for a collector (#31, #49, #51) and built what the first trial asked for (#33, #77, #78).

The registry now holds 455 sources: 3 `automatic`, 75 `capture` and 377 `link`. No source became `automatic`: every list that exists sits on a platform that says no.

### How it was checked

- Each site's robots file was read once, then its terms where it links any, then the page itself, once, all with Jill and Seek's own User-Agent. For a list a platform serves, the platform's robots file and terms were read too.
- A source clears only when robots allow the page, the terms do not forbid automated reading, and a plain request is answered in full with no bot check or login. Each answer is in the entry's `checkNote` (`packages/sources/src/registry/checked-2026-12-11.ts`).
- No account was made, no form was sent, no organization was contacted, and no single animal's page was opened on any of these sites.
- **One thing went past #51's "one fetch per page".** The app's fetcher called four of these pages bot checks (Bloomington's, Marshmallow's, Mesabi's and Lake of the Woods'). Each was asked for once more, with the same User-Agent, to see which marker had fired: every one was the whole page, loading a captcha script for a form of its own, and none asked the reader for anything. Their notes say so.

### What each page was

| Source | Shape of the page | Shows strays or found dogs | Outcome |
| --- | --- | --- | --- |
| Companion Animal Care and Control (#49) | An Airtable shared view in a frame | Yes: the animals in its care | Airtable's robots file disallows embeds and shared views. Link. |
| Wadena County Humane Society | A Shelterluv embed, drawn by Shelterluv's script | Yes | Shelterluv's terms forbid it. Link. |
| Tri-County Humane Society | Its lost and found page is its own HTML; its adoption pages are Shelterluv embeds | The page listed none; strays are labelled on the adoption pages | Shelterluv's terms forbid it. Link. |
| Humane Society of Otter Tail County | A link to a Petango list | Yes (empty on the day) | PetPlace's terms forbid it. Link. |
| Lakes Area Humane Society | A Petango list in a frame | Yes | PetPlace's terms forbid it. Link. |
| The Babinski Foundation | Two Petango lists in frames | Yes: strays, and lost reports | PetPlace's terms forbid it. Link. |
| Paws and Claws Humane Society | A Petango list in a frame | Yes: found dogs | PetPlace's terms forbid it. Link. |
| Bloomington's animal shelter | A Petango list in a frame | Yes: the animals impounded, also for Richfield, Eden Prairie and the airport police | PetPlace's terms forbid it. Link. |
| Marshmallow Animal Shelter | A list in the page's own HTML, on a RescueGroups site | Yes (none on the day); a card gives a name and a photo only | Nothing forbids a read. Not built: it needs each animal's page and a crawl delay of 500 seconds the fetcher can't keep yet. Link. |
| Great River Rescue | Posts in the page's own HTML | Yes, but the newest was from May 2023 | Not a live list. Link. |
| Mesabi Humane Society | Pictures only | Yes, with no text | Nothing a reader could use. Link. |
| Humane Society of the Lakes, Lake of the Woods, Winona Area, Pope County, Scruffy Tails | Advice, links or a form | No list | Link. |

- **Petango** is PetPoint's web service: a shelter's own export of its list, at an address that carries the shelter's web-service key. Those addresses are not in the registry or anywhere in this repo. `ws.petango.com` has no robots file and its lists carry no terms, but `www.petango.com` redirects to PetPlace, whose terms cover the websites its owner operates and forbid robots without written permission. That is read as a no until the operator says otherwise.
- **24PetConnect, other agencies (#31):** no other Minnesota agency's list was found from the site's public pages. Its list of shelter partners is a form to send, and its site-wide search is a script's request: neither was used. #31 stays open.
- **Still the owner's to do:** written permission from PetPlace (five holders' lists), Shelterluv, Petkey and Pet FBI. Each has a `Do:` draft on the board.

### A dog's own page, and the fetcher

A stray's card on 24PetConnect carries no colour; the dog's own page says it. On 2026-12-11 one such page was asked for: no robots file, the same terms, and a full answer to a plain request. The page loads a captcha script and carries no captcha in its own HTML, and the fetcher took that script for a bot check, so the page was asked for once more to see why, as the four above were.

The fetcher now tells two things apart. A challenge page stands in place of the content, and its own words and headers always block. A captcha widget's marker blocks too, unless the request says what the page's content looks like (`holds`) and the page has it. Only the stray list's request for a dog's page says so. Nothing answers or passes a check: a page is read only when its content is already there.

Each stray's page is read once, ever, for its colour words, at most 20 pages in one read (#33). All 34 strays listed that day had a page that read, and every one gave its colour.

### What the second trial found

The same trial as the first, on the pages saved for this run (62 listings): every listed dog searched for as its owner might word it, and each stray turned into a lost post and paired. The figures are counts over real listings, and nothing from a listing is kept here.

| | First run | With the band rule (#77) | And with colours (#33) |
| --- | --- | --- | --- |
| The true listing ranked first | 50 of 62 | 50 of 62 | 55 of 62 |
| The true listing in the first five | 62 of 62 | 62 of 62 | 62 of 62 |
| The true listing's band | 61 strong, 1 possible | 61 strong, 1 possible | 62 strong |
| Other listings banded possible, per search | 10.1 | 5.8 | 6.2 |
| Other listings banded strong, per search | 2.0 | 2.0 | 2.4 |
| Harder wording: the true listing ranked first | 47 of 62 | 47 of 62 | 52 of 62 |
| Harder wording: other possible, per search | 9.3 | 6.2 | 6.7 |
| Pairs kept for 34 lost posts | 611 | 416 | 459 |
| The true stray first among its lost post's pairs | | 23 of 34 | 31 of 34 |

What changed in the matcher:

- **The band rule (#77).** A listing whose breed is unlike the dog's is never banded above weak unless its colour agrees in full. Its rank is untouched.
- **Colour by its share.** Any one shared colour used to count as the whole colour agreeing, so once strays carried colours the other pairs climbed back to 616. A colour now earns the share of the shorter description the other one answers: all of it for "black" against "black and white", half for "black and white" against "black and tan".

What is still thin: the other listings banded strong went up, from 2.0 to 2.4 a search. They are dogs of the same breed family, colour, size and sex, taken in in the same town in the same weeks, and the trial's shelter takes in many alike. A dog of a "mixed breed" with no colour given still reaches possible on place, time, size and sex.

## Checked on 2026-12-19: the other shelters on 24PetConnect (#31)

A search by hand on 2026-12-17 had found about a dozen more shelters on the site, each known by a shelter code. This pass asked whether each has a plain list page, as Minneapolis's lists are, and built a collector for the ones that do.

### How it was checked

- The site's robots file, its terms and then each page were asked for once, at least ten seconds apart, with Jill and Seek's own User-Agent. No form was sent, no account was made and nobody was contacted.
- **Robots:** still no file (404).
- **Terms:** the PDF every page links, read in full again, is as it was on 2026-12-11: last revised April 2017, personal and non-commercial downloading allowed, written consent for public or commercial reuse, no use that could damage or impair the site, and nothing against automated reading. It names Pethealth as the site's owner and operator and calls itself, with a privacy policy and an acceptable use policy the site does not link, the entire agreement for the site's use.
- **PetPlace's name is on the site now.** The pages carry PetPlace's name beside the site's own, and link to it. PetPlace's terms (last updated 2023-09-16, read in full in a browser) forbid robots and data mining without written permission on the sites its owner operates, of which they name only PetPlace.com. 24petconnect.com does not link those terms, and links its own. So its own terms are the ones kept here, as they were for Minneapolis's lists. This is a judgment, and it is the owner's to overrule: Petango, which has no terms of its own and whose home page is PetPlace's, was read as a no on 2026-12-11 for PetPlace's terms. #31 has the question.

### What the site has

- **Lists with a name of their own** (`/MACCStrayPets`) were found only for Minneapolis. A name the site does not know answers like an empty list ("Animals: 0 - 0 of 0"), with no error, so a list's name can't be found by trying: one guess was made, and no more.
- **Every shelter has a page at its shelter code**, as in `/PP0000?at=DOG`. It is the same grid as Minneapolis's lists, 30 cards to a page under the same count line, and the same reader reads it.
- **That page is the site's "adopt" view**, the dogs the shelter shows for adoption. A card gives a name, a sex, breed words, an age, the day the dog came in and the shelter, and no colour, weight or place. Its photo is kept on petango.com.
- **A shelter's found animals are not on its page.** They show only in the site-wide search, which is a script's request and has no address of its own. Opened once by hand in a browser, outside the collectors, a "found" search near the metro listed 97 animals: 55 of Minneapolis's, 24 of Bloomington's animal control, 13 at two Animal Humane Society sites, one at Crossroads and four of the public's reports. Bloomington's own page held none of its 24.
- **A dog's own page** is `/<code>/Details/<code>/<number>` from a shelter's page, and `/DetailsMain/<code>/<number>` from the search. One was asked for, once: the fetcher took it for a bot check (the page loads a captcha script, as Minneapolis's dog pages do) and it was not asked for again. No collector asks for these pages.

### What each shelter's page held

| Shelter | Code | Dogs on the day | Outcome |
| --- | --- | --- | --- |
| Crossroads Animal Shelter, Buffalo | PP6083 | 2 | Read: `crossroads-adoptable` |
| The Humane Society of Kandiyohi County, Willmar | PP25 | 9 | Read: `kandiyohi-humane-adoptable` |
| Paws and Claws Humane Society, Rochester | PP3022 | 49, on two pages | Read: `paws-and-claws-rochester-adoptable` |
| Paws and Claws Rescue and Resort, Hackensack | PP5960 | 10 | Read: `paws-and-claws-hackensack-adoptable` |
| The Babinski Foundation, Pequot Lakes | PP5754 | 38, on two pages | Read: `babinski-adoptable` |
| Headwaters Animal Shelter, Park Rapids | PP648 | 12 | Read: `headwaters-adoptable` |
| Humane Society of Burnett County, Webster, Wisconsin | PP932 | 12 | Read: `burnett-county-adoptable` |
| Sioux Falls Area Humane Society, South Dakota | PP1956 | 31, on two pages | Read: `sioux-falls-adoptable` |
| Sioux Falls Area Humane Society, its second code | PP1957 | 0, of any animal | Not read: an empty page |
| Lakes Area Humane Society, Alexandria | PP6312 | 0, of any animal | Not read: an empty page |
| Bloomington's animal control | PP19940 | 0, of any animal | Not read: its animals show only in the search |
| Animal Humane Society (Coon Rapids, Golden Valley, Woodbury) | PP1459, PP1460, PP1462 | Not asked for | The owner's decision (#31): its own site's robots file refuses AI agents by name |
| Eau Claire's humane association, Wisconsin | PP179 | Not asked for | Left out: its own site refused a read |

### What is read, and how

- **Eight more lists**, one collector each on the shared reader (`packages/sources/src/collectors/shelter-pages.ts`), each read whole at most once an hour. A "no" on any list of the site stops all twelve.
- **A dog's kind** is `shelter-stray` only when its card says "stray" (one shelter names a dog in its hold by the town and the day), and `unknown` otherwise. These are the dogs a shelter offers for adoption: a lost dog can be among them once its hold has ended, which is why they are worth pairing.
- **A dog's place** is its shelter's county, at county precision: the card does not say where the dog was found.
- **No photo.** The photos are on petango.com, which is not read, so no photo address is kept and these dogs have no photo and no photo print. The listing's link opens the dog's page, photo and all, in the owner's browser.
- **No colour.** The card has none, and the dog's own page is not asked for.
- **`dogKeyOf`** now reads `/DetailsMain/<code>/<number>` and a shelter's own page as the same dog, so a post a look saves from the search goes into the list's listing of that dog. A page under the public's code (`Public`) never names a dog.

The registry now holds 465 sources: 12 `automatic`, 76 `capture` and 377 `link`.

### Still open

- **Animal Humane Society on 24PetConnect:** the owner's decision, on #31.
- **Whether PetPlace's terms reach 24petconnect.com:** the owner's to overrule, on #31. A written answer from the operator would settle it, and the same letter could ask about the Petango lists.
- **A shelter's found animals,** Bloomington's among them: only the site-wide search shows them. Reading it means sending a script's request, which stays outside what the collectors do unless the owner decides otherwise.
- **Colours for these dogs:** each dog's own page would give them, as it does for Minneapolis's strays. The one page asked for was not read, so this waits on a second look at that page.
