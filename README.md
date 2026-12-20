# Fandango Movie Reports

Owner-triggered USA showtime and seat-count reports for multiple Fandango movie IDs and dates. Independent of the DADA repository, website, schedules, credentials and manually approved seat exclusions.

## Hosted Report Studio

Open **https://sathvikm9.github.io/fandango-movie-reports/**. The hosted site loads the newest completed report automatically; choose an older run from **Report history** by movie code/name, show date and scan completion time. Open the **Sales growth** tab to compare the open report with an earlier completed scan of the same movie, show date and ZIP scope: total, per-format and per-theatre change in booked/held seats and estimated gross, and the time between scans. Only shows with seat counts in both scans are compared; new shows, shows no longer listed and unknown maps are counted separately so they never look like sales or drops. Choose which earlier scan to compare with; a rebuilt copy of a scan replaces that scan in the list. The offline viewer compares imported ZIPs of the same movie/date/scope. Each history row has an × to hide it on this device; **Restore hidden** brings it back. Nothing is deleted from GitHub. You can still import a ZIP/JSON and download a JPEG. Hosted history fetches public, read-only JSON from this repository's `data` branch. Imported files are processed in the browser and never uploaded. There is no login, analytics or client-side GitHub token. The content-security policy permits report downloads only from `raw.githubusercontent.com`; external booking/GitHub links open only when chosen.

The fictional demo is clearly labelled on screen and on downloaded demo images. Opening an actual report removes the demo banner; past completed runs and imported reports remain selectable. Filters, notes, theatre detail, responsive pagination and report downloads run locally. Closing or reloading the tab clears imported files. This site reads completed scans; the separate owner-controlled Actions workflow still handles scanning.

GitHub Pages deploys on changes to the site/build code on `main`, or via **Publish report studio to GitHub Pages > Run workflow**. Each successful scan updates `history-index.json` on the separate `data` branch, so new results appear without redeploying the site. The index points to immutable data-branch commits: repeated scans never overwrite historical selections. **Publish existing report history** backfills the index from previously completed scans without contacting Fandango. `npm run build:pages` produces `_site/index.html` with no preloaded dataset. Refresh History in the site if a just-finished scan is not listed yet.

## Offline Interactive Viewer

Download `viewer.html` from this repository and open it in a current Chrome or Edge browser. Drop a report ZIP (or `latest.json`) onto it, choose a file, paste a copied file, or paste the JSON text. No server, upload, account or internet connection is needed. Older browsers that cannot decompress ZIPs can import extracted JSON instead.

The viewer provides report switching between imported files, search, state/chain filters, weighted totals, state/chain/format breakdowns, theatre details and every show. Data Notes lists affected warning theatres, showtimes and reasons; each theatre opens its show detail. One **Download Report** button saves a white JPEG summary with date-only heading (e.g. `Jan 12th shows`), Central/IST source check times, summary cards, all state totals, top 20 grossing theatres, chain and format summaries and totals. Formats are never guessed from theatre names. New scans give D-Box, 4DX, IMAX, Dolby Cinema, ScreenX, RPX and XD their own rows, identified from the show's own format header and amenities. A show with two tags counts once, in that priority order: combined XD/D-Box counts as D-Box and Ultra 4DX (4DX + ScreenX) as 4DX. Dolby Atmos is sound only and does not make a show Dolby Cinema. Other premium groups become Other PLF, while standalone 3D stays 3D. Reports scanned before the Dolby Cinema, ScreenX and 4DX rows existed keep those shows under Other PLF, because their amenity names were not saved. The two older Jan 11/12 ZIPs are corrected on import for exact show hashes whose XD amenities were verified; their remaining generic premium shows become Other PLF. Current filters apply to the entire image; table pagination and UI sort do not limit or change the top-gross ranking. No movie title, premieres or day-one label is added. The Actions artifact still includes the full CSV separately; its `report.html` has the same format breakdown, and both it and `shows.csv` carry a Format column for every show.

The viewer recalculates from records, not the saved summary. Files stay in tab memory; closing the tab clears them. Reimport to reopen a report. Unknown data and source discrepancies remain visible. ZIP-bundled HTML is never executed. Image encoding is local; no external fonts or rendering services are used.

Run `npm run build:viewer` to regenerate the single file from `web/`. `node tools/build-viewer.mjs latest.json output/my-report.html` optionally builds a private local copy with that report preloaded; generated `output/` is gitignored. Never commit private preloaded reports without permission.

## Run From GitHub

1. Open **Actions > Generate movie reports (manual only) > Run workflow**.
2. For different movies on different dates, enter `movie_date_pairs`, for example `111111:2027-01-11,222222:2027-01-13,333333:2027-01-09`. Replace those example IDs with real numeric Fandango movie IDs, not IMDb/TMDB IDs or theatre IDs. This creates exactly three jobs, one for each specified pair.
3. Leave `movie_ids` and `dates` blank when using pairs. Alternatively, leave `movie_date_pairs` blank and supply `movie_ids` plus `dates` to scan every movie on every date, as before. Mixing formats is rejected rather than silently creating unwanted scans.
4. Optionally enter `movie_names` for readable job/history labels. For one movie, enter `Kaaka`; for several, enter `248728=Kaaka;247784=Dada`. IDs still determine the scanned movie. A name is carried forward on later scans of the same movie/date if the field is left blank.
5. Select `seats` for discovery + seat maps + estimated gross, or `showtimes` for discovery only.
6. For a quick pilot, enter `75270` under `search_zips`. Leave it blank for the bundled nationwide ZIP plan. Pilot and nationwide data are kept separately.
7. Use the checkbox guide below. For a normal fresh scan, leave `resume` checked, `include_next_day` and `recalculate_only` unchecked, and check `confirm_access` only if you have the required permission.
8. Open the hosted site and choose the completed scan from Report history. The Actions artifact remains available for ZIP/HTML/CSV download for seven days.

Explicit pairs run only the requested combinations. The same movie can appear in several pairs for several dates. Duplicate pairs are removed. The alternative ID/date lists remain a cross-product: two IDs and two dates create four jobs. Maximum in either format: four distinct movies, seven distinct dates, twelve actual combinations per dispatch. The plan job lists every exact movie/date before scanning. Jobs run sequentially, not in an uncontrolled burst. There are no cron schedules, emails, account logins, seat selections or ticket holds.

### Checkbox Guide

| Option | Normal setting | Check when | Uncheck when |
| --- | --- | --- | --- |
| `resume` | Checked | Continuing a paused or failed job with the same movie/date/mode/ZIP scope within six hours. Also safe on a completed report: that starts fresh. | You deliberately want to discard unfinished progress and restart. |
| `include_next_day` | Unchecked | Investigating a specific missing late-night show not returned by the selected-day search. This doubles baseline listing queries; if changing an unfinished scan to this mode, also uncheck `resume`. | Normal scans, including shows after midnight returned on the selected cinema day. |
| `recalculate_only` | Unchecked | Correcting an existing completed report with updated counting rules, with the identical movie/date/mode/ZIP scope. No source requests; `checkedAt` stays old. | You need new showtimes, seat maps or a new checked-at time. |
| `recheck_unresolved` | Unchecked | A completed report has unresolved shows that may have been a temporary Fandango or theatre glitch. Asks Fandango again only for those shows (general admission skipped) and for map-only shows, which may now verify, with no theatre search: seconds instead of a full scan. Same movie/date/mode/ZIP scope. | You need new showtimes or a fresh full scan. Cannot be combined with `recalculate_only`. |
| `confirm_access` | Unchecked until confirmed | You have appropriate permission to collect and publish the data and accept source/GitHub limits. Required even for recalculation. | You do not have that permission; the workflow should not run. |

The checkboxes do not change which movie/date pairs are scanned, except `include_next_day` adds another source date per pair. `resume` never silently reuses a completed report.

## Large Scans And Resume

Each job runs for approximately forty minutes of scanning, with a fifty-five-minute Actions timeout allowing setup, publication and cleanup. Every query/map is checkpointed locally; progress is committed to the separate `data` branch at most once a minute and at normal exit. A hard runner interruption may require repeating the most recent minute of requests.

When a job says **Paused safely**, dispatch the same movie ID, date, mode and ZIP scope with `resume=true`. Completed discovery requests/maps are skipped. Checkpoints older than six hours are restarted to avoid combining very old work with fresh data. Dispatching after a completed job starts a fresh scan; it does not return a cached result instead.

If only one combination is unfinished, submit only that ID/date when resuming: submitting previously completed combinations starts new scans for them. Native GitHub concurrency is not a durable public request queue; avoid submitting multiple overlapping workflow runs. An owner may cancel a run, then resume it later.

2,000 shows are not an application cap. Duration depends on show count, discovery, pagination, source latency and retries. At least one second separates seat-request starts, so 2,000 maps alone need at least 33 minutes; discovery adds more. Such a combination may require multiple manual resumes. Free compute does not mean unlimited source access or instant results.

Discovery defaults to the selected Fandango cinema day only: 1,308 initial ZIP queries rather than 2,616, before pagination and previously discovered theatre ZIPs for this movie/date/scope. This is the same 1,308-ZIP base market plan bundled with DADA; DADA's actual searches can be higher because it adds previously discovered theatre ZIPs from its own scans. A fresh movie in this repository has no such history. A larger ZIP count does not establish more complete theatre coverage without a verified Fandango search radius and theatre inventory. Returned next-calendar-day shows before 4 AM are still retained. Enable `include_next_day` only as an explicit additional sweep when investigating a suspected source omission, not routinely. Fandango grouping is source-controlled; this is not a guarantee that every theatre follows identical rules.

The latest measured full run (Dec 23 movie 247784) issued 1,308 baseline listing queries and checked 444 maps: discovery took about 11 minutes and seat maps about 8 minutes. The configured start-to-start gaps are at least 500 ms for listing requests and 1 second for seat-map requests, or 18 minutes 18 seconds minimum for those counts before response latency. Faster calls or concurrent requests may trigger source restrictions; there is no supported safe rate increase to claim. For a faster *limited* check, use pilot ZIPs or `showtimes` mode and understand that neither is a full national seat report.

Resuming an unfinished legacy two-day checkpoint with the new default removes pending next-date queries while preserving completed selected-date work and valid discovered listings. An already running job continues its original code; to adopt the new policy immediately, cancel it and dispatch the same inputs on `main` with `resume=true`. The most recent minute of unsaved work may repeat. Enabling the extended fallback on an unfinished cinema-day scan requires `resume=false`.

The previous completed report is retained until a discovery sweep finishes. Partial progress is never presented as a complete nationwide result. After the first seat-map sweep, the server waits 30 seconds and retries each unknown map, including general-admission and counting-discrepancy responses (second attempt). It then waits another 30 seconds and gives every map that is still unknown a third attempt, except general-admission shows, which have no assigned seat map. Sold-out map responses and listings without a usable hash are not retried: the map endpoint cannot provide ordinary geometry in those cases. An HTTP 403/429 stops the scan instead of starting a retry. Both retry passes are checkpointed and resumable, and the Actions summary reports attempted and recovered maps for each pass. A transient retry failure does not discard a first-pass map with raw evidence. Unknown individual seat maps remain explicitly unknown, rather than zero sold. All-failed seat batches do not replace a readable completed report.

## Results And Storage

Only this repository's `data` branch is written:

```text
movies/<movieId>/<YYYY-MM-DD>/<nationwide-or-ZIP-scope>/<seats-or-showtimes>/
  checkpoint.json
  history.json
  latest.json
  report.html
  shows.csv
source-pause.json
history-index.json
```

Artifacts expire after seven days. The data branch retains latest files and earlier completed revisions in Git history; the hosted site fetches them through the public history index. Monitor repository size and plan retention before frequent high-volume use. Public repository code and report data are visible to everyone. GitHub Pages hosts the viewer, not a scan API.

## What Counts Mean

- Booked means source reserved/held seat-map positions, not confirmed paid sales.
- Wheelchair and companion positions are included in total capacity and occupancy; `O`/`X` non-sale positions do not contribute to booked count or gross.
- `R` does not distinguish paid bookings, temporary holds and implicit blocked positions. Do not treat all R as sold, or discard all R as blocked. Counting policy version 3 first reconciles a capacity gap when valid provider availability exactly matches the individual available records and provider capacity does not exceed mapped positions. It subtracts explicit non-sale positions first, then the remaining gap from R positions. Aggregate corrections are labeled `provider-reconciled`, not exact sales. Original counts and gross evidence are retained in `rawMap`; excluded seat identities are not invented.
- Independently, `count-agreement` is permitted when valid provider total minus provider available equals raw map R count, and provider capacity can contain observed available plus reserved positions. This recovers booked/held estimates and correctly priced gross despite geometry disagreement. Explicit O/X positions are not booked. Capacity is labeled `provider-estimate`; `available` contains only observed map A/H positions. Extra reported capacity is recorded as `unmappedCapacity`, never invented seat IDs or observed availability. Capacity may therefore exceed available + booked + explicit retained non-sale counts. Occupancy uses that flagged provider-capacity estimate.
- `map-only` is used when Fandango sends no usable seat totals for a show but the seat map adds up: booked/held, capacity and gross come from the map as drawn, with no provider cross-check. Saved discrepancies caused only by missing totals become `map-only` on `recalculate_only`. Not used as sold-out capacity history.
- `drawn-seats` is used when Fandango's available count equals the available seats drawn on the map exactly, but its total also counts seats that are not drawn anywhere. Those undrawn seats are all unavailable and cannot be booked online (a booked seat appears as R on the map), so booked/held, capacity and gross come from the drawn seats, and the undrawn seats are reported as unmapped capacity, never as booked. Box-office sales of undrawn seats, if any, cannot be seen. Saved discrepancies of this shape become `drawn-seats` on `recalculate_only`. Not used as sold-out capacity history.
- `availability-differs` is used when the R seats are clear but Fandango counts a few non-R seats differently, usually wheelchair spaces marked `O` on the map or undrawn seats. It applies only when Fandango's available count is above the map's, its unavailable count covers every R seat, the map covers at least 75% of Fandango's seats and the gap is at most 5 seats or 10% of capacity. Booked/held and gross come from the R seats; `bookedUpperBound` records the most Fandango's numbers allow. Larger or opposite gaps stay unknown.
- `theatre-system-error` means Fandango could not reach the theatre's ticketing system (`PosCommunicationError`). After the normal retries the scan waits 2 more minutes and asks those shows once more (skipped if the time budget is short); anything still failing can be fetched later with `recheck_unresolved`.
- If neither rule applies, the show stays `unknown / counting-discrepancy`: raw evidence is preserved, but no capacity, booked count, occupancy or gross enters totals. Unknown is not zero. Groups are not presented as corrected category-specific counts without exact excluded identities.
- Gross uses a seating area's unambiguous listed adult/base ticket price. Fees, taxes, refunds, discounts and actual amounts paid are unavailable. Ambiguous prices remain unknown. Gross totals may cover only priced maps.
- Money display uses the requested 40-cent rounding threshold; CSV/JSON preserve cents.
- A sold-out estimate needs current `PerformanceSoldOut` confirmation plus previously verified or provider-reconciled capacity for the exact movie/date/theatre/hash/time. Corrected capacity is retained in history; extra R map positions never return in the fallback. A newly encountered sold-out show without history remains unknown. Generic failures never imply sold out.
- Count-agreement-only maps do not qualify as verified sold-out capacity history. Their geometry is unresolved, even though the current reserved count agrees. Uniform known prices can recover previously suppressed gross during saved-report migration; mixed-price gross stays unknown unless original per-area gross evidence was retained.
- DADA-specific front-row exclusions and manual gross entries are NOT imported. Movie-specific corrections require audited, exact-identity rules, never global heuristics.
- The target date includes returned next-day performances before 4 AM in each theatre's local time. Only the selected source cinema day is queried by default; a separate following-date sweep is optional. Full ZIP-plan completion is not proof of exhaustive USA theatre coverage.

### Blocked Seats List

Some theatres keep a few seats reserved (R) in every show: broken, house or staff seats. Fandango does not mark them, and its own totals count them as sold, so they would inflate booked/held and gross. Every seat-map scan now saves the show's **screen** (Fandango's `auditoriumId`) and the exact labels of its R seats.

`data/blocked-seats.json` is the owner's audited list, one entry per theatre and screen:

```json
{"theaterId": "aavbq", "theater": "Cinemark Bistro Charlotte", "screen": "2", "seats": ["A6", "F7", "J11"], "note": "R in all 6 shows, checked 2026-12-19"}
```

- `theaterId` is the Fandango theatre ID (the `tid` in booking links), `screen` the screen number shown in reports, `seats` the seat labels.
- A listed seat is removed only when it is R in a show on that exact theatre and screen. The same label on another screen is never touched. Its own seat price comes off gross.
- Reports keep both numbers: **Booked/held** (blocked removed) and **Booked/held (raw)**, plus the removed seats per show. Nothing is hidden.
- If a listed seat is not reserved in a show (free, not for sale or no longer in the map), the show is flagged under Theatres to check so the entry can be reviewed.
- Each completed scan lists **Possible blocked seats**: seats R in every show (3+) on one screen while every show was at most half full. They are suggestions only; check them and copy real ones into the file. The Actions summary prints them ready to paste.
- After editing the file, run `recalculate_only` on a completed report to apply the new list without rescanning. Reports scanned before screens were saved cannot be adjusted.
- `npm test` validates the file, so a broken edit stops the workflow before any source request.

### Correct Saved Reports Without Rescanning

Set `recalculate_only=true` in Run workflow with the same movie/date/mode/ZIP scope as a completed report. The job reads saved counts, applies the current counting policy, regenerates HTML/CSV/JSON and updates history without any Fandango requests. Source `checkedAt` remains unchanged; `recalculatedAt` records the correction time. A correction to an implicitly excluded R count requires a uniform known price; mixed-price exclusions leave gross unknown because exact excluded seat identities are not established.

The offline viewer applies the same policy to older ZIPs at import. Re-download the current `viewer.html` to see corrected totals; old viewer copies and already downloaded ZIPs do not update themselves.

## Source And Hosting Restrictions

Use only with appropriate permission. Fandango's published terms restrict automated extraction and aggregation; accessible endpoints do not grant reuse permission. GitHub also restricts Actions use as a public serverless backend. This is an owner-controlled publication tool, not an unrestricted visitor-triggered service. A confirmation checkbox does not create permission or guarantee compliance.

HTTP 403/429 immediately stops new requests, saves progress and applies a repository-wide one-hour source cooldown. Further matrix jobs do not access the source during cooldown. No proxy rotation, CAPTCHA bypass, credential harvesting or rate-limit evasion is implemented. Cancellation bypasses final cleanup, but the last remotely saved checkpoint remains usable.

Standard Linux runners for public repositories currently have no metered Actions minute charge; GitHub usage policies, queueing and artifact/storage limits still apply. Do not enable larger paid runners. No extra service or payment method is required by this code.

## Development

Node 22 or newer; no third-party runtime dependencies.

```sh
npm test
MOVIE_IDS=247784 SHOW_DATES=2026-12-23 SEARCH_ZIPS=75270 \
SCAN_MODE=showtimes CONFIRM_ACCESS=true npm run scan
```

Local execution writes only ignored `state-data/` and `output/`. Remote publication requires `PUBLISH_DATA=true` and the dedicated data checkout used by Actions. Never set this workflow up inside the DADA repository.

Read `ENDPOINTS.md` and `AGENTS.md` before modifying parsers or scan behavior. Tests are offline; live scans run only through explicit owner dispatch.

## Postal Attribution

The bundled plan was derived from 40,977 GeoNames postal centroids, with search centres within approximately forty miles of source centroids, plus core markets. It is a search strategy, not a theatre census or a guaranteed Fandango search radius. See `data/coverage.json` for provenance and aliases. Postal source: [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
