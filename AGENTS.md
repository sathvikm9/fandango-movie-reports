# Agent Guide

- Work only in this repository. Do not change `sathvikm9/PeddiVinayaka`, its Actions, data branch or deployed DADA website.
- Keep manual owner dispatch only. No new schedules, emails or public scan API without an explicit user request and an appropriate authorized source arrangement.
- Workflow inputs are numeric movie IDs and real ISO dates, never shell fragments or arbitrary endpoints. Use environment variables for Actions inputs; never interpolate user input into a shell script.
- `movie_date_pairs` specifies exact `ID:YYYY-MM-DD` requests; never expand it into a Cartesian product. The legacy `movie_ids` + `dates` lists still form a Cartesian product. Reject mixed formats and deduplicate pairs. Keep per-movie/date/scope/mode isolation and test that unrelated dates are never scheduled.
- Default to offline tests. Do not run nationwide source scans just to test a code edit. Use mocks, then an explicitly requested small ZIP pilot.
- `src/config.mjs`: validation and business dates. `src/listings.mjs`: source listing parser and merge identity. `src/seats.mjs`: map counting/pricing/history. `src/source.mjs`: paced read-only source adapter. `src/engine.mjs`: checkpointable discovery/seats/retry state machine. `src/run.mjs`: filesystem/publication and cooldown. `src/report.mjs`: escaped HTML and CSV. `web/core.mjs` `salesGrowth`: compares only shows known in both scans.
- Preserve explicit soldout/disabled performances and next-day-before-4-AM listings. Never merge auditoriums by clock time.
- Query only the selected source cinema day by default. Do not restore an unconditional next-date sweep: it doubles initial requests unnecessarily for observed cinema-day groupings. Keep the extended sweep opt-in, and preserve selected-day progress when migrating old checkpoints.
- Use shared `src/seat-policy.mjs` for backend and viewer. Separate count confidence from geometry: matching provider unavailable and map R may recover reserved counts even if capacity/availability differs. Mark these `count-agreement`, preserve provider-estimated capacity and `unmappedCapacity`, and report only observed map availability. Never use these as verified sold-out capacity history. Keep the original matching-availability capacity-gap rule, explicit O/X exclusions and unresolved-data safeguards. R is not proof of a sale or a blocked seat. No invented seat identities or mixed-area pricing assumptions.
- No DADA-specific overrides, row exclusions or manual gross values belong in this generic scanner. Any future exception must be separately audited and exact-show scoped.
- No holds, purchases, account sessions or checkout POST requests. No proxies, CAPTCHA bypass or source restriction evasion. HTTP 403/429 stops work and persists the cooldown.
- Never call reserved/held estimates confirmed sales. Show unknown when no counts/prices exist. Keep previous completed data on failed discovery or all-failed maps.
- Every request saves local progress. Commit checkpoints no more often than once a minute. Save before exiting on time budget or restriction.
- Do not commit raw SVG maps, access tokens, email credentials, unrelated personal data, node_modules or local output.
- Run `npm test` and `git diff --check` before pushing. Test multi-movie/date isolation, failures, resumes and output escaping when changing behavior.
