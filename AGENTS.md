# Agent Guide

- Work only in this repository. Do not change `sathvikm9/PeddiVinayaka`, its Actions, data branch or deployed DADA website.
- Keep manual owner dispatch only. No new schedules, emails or public scan API without an explicit user request and an appropriate authorized source arrangement.
- Workflow inputs are numeric movie IDs and real ISO dates, never shell fragments or arbitrary endpoints. Use environment variables for Actions inputs; never interpolate user input into a shell script.
- Input lists form a Cartesian product. Keep per-movie/date/scope/mode storage isolation. Verify pricing/history cannot cross those boundaries.
- Default to offline tests. Do not run nationwide source scans just to test a code edit. Use mocks, then an explicitly requested small ZIP pilot.
- `src/config.mjs`: validation and business dates. `src/listings.mjs`: source listing parser and merge identity. `src/seats.mjs`: map counting/pricing/history. `src/source.mjs`: paced read-only source adapter. `src/engine.mjs`: checkpointable discovery/seats/retry state machine. `src/run.mjs`: filesystem/publication and cooldown. `src/report.mjs`: escaped HTML and CSV.
- Preserve explicit soldout/disabled performances and next-day-before-4-AM listings. Never merge auditoriums by clock time.
- Query only the selected source cinema day by default. Do not restore an unconditional next-date sweep: it doubles initial requests unnecessarily for observed cinema-day groupings. Keep the extended sweep opt-in, and preserve selected-day progress when migrating old checkpoints.
- Use shared `src/seat-policy.mjs` for backend and offline viewer counting. Reconcile only with valid provider capacity and matching map availability. Remove explicit non-sale positions before subtracting a residual capacity gap from R. R is not proof of either a sale or a blocked seat. Preserve raw evidence and label provider-reconciled estimates; unknown discrepancies do not enter gross/occupancy/booked totals. Never invent excluded seat identities or assume a price for mixed-area corrections.
- No DADA-specific overrides, row exclusions or manual gross values belong in this generic scanner. Any future exception must be separately audited and exact-show scoped.
- No holds, purchases, account sessions or checkout POST requests. No proxies, CAPTCHA bypass or source restriction evasion. HTTP 403/429 stops work and persists the cooldown.
- Never call reserved/held estimates confirmed sales. Show unknown when no counts/prices exist. Keep previous completed data on failed discovery or all-failed maps.
- Every request saves local progress. Commit checkpoints no more often than once a minute. Save before exiting on time budget or restriction.
- Do not commit raw SVG maps, access tokens, email credentials, unrelated personal data, node_modules or local output.
- Run `npm test` and `git diff --check` before pushing. Test multi-movie/date isolation, failures, resumes and output escaping when changing behavior.
