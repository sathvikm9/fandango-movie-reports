# Source Adapter Notes

These are observed website endpoints, not a documented or supported partner API. Source schemas/access can change. No API key is used; do not add stolen credentials or bypass access restrictions. Obtain permission before collecting or republishing data.

## Showtime Discovery

```http
GET https://www.fandango.com/napi/theaterShowtimeGroupings/<movieId>/<YYYY-MM-DD>?isdesktop=true&zip=<5-digit-ZIP>&isDesktopMOP=true&partnerRestrictedTicketing=
Accept: application/json
X-Requested-With: XMLHttpRequest
Referer: https://www.fandango.com/
```

For later pages append `page=2`, etc. Observe `theaterShowtimes.paginated.totalPages`. Never accept an unbounded page count. Query the selected source cinema day by default; retain returned next-calendar-day local showtimes earlier than 04:00. A separate following-date sweep requires explicit `include_next_day=true` and is not normally needed. In the tested Dallas DADA response, the Dec 23 endpoint already included Dec 24 02:00 and 02:50; the Dec 24 endpoint added no relevant shows. This sample is not proof of identical grouping for every source listing.

Relevant response structure (illustrative, not a full captured response):

```json
{
  "theaterShowtimes": {
    "paginated": {"totalPages": 1},
    "theaters": [{
      "id": "abcde", "name": "Example Cinema", "city": "Dallas", "state": "TX", "isTicketing": true,
      "variants": [{"filmFormatHeader": "Standard", "amenityGroups": [{
        "movieID": "123456",
        "showtimes": [{
          "type": "available", "dateLocal": "2026-12-23T17:00:00-06:00",
          "ticketingJumpPageURL": "https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=123456&tid=abcde&showtimehashcode=v2-example"
        }]
      }]}]
    }]
  }
}
```

Validate the movie ID both in the amenity group and booking URL; validate theatre ID and HTTPS host. Keep explicit available/soldout/disabled non-expired performances. The same clock time can represent different auditoriums: deduplicate only by exact source hash within the theatre, not by time.

## Seat Preview

Extract `showtimehashcode` from the validated booking URL. It is an opaque identity, not a string to decode:

```http
GET https://www.fandango.com/napi/seatMap/<URL-encoded-v2-hash>
Accept: application/json
X-Requested-With: XMLHttpRequest
Referer: https://www.fandango.com/
```

Typical fields: `tmsId`, `totalSeatCount`, `totalAvailableSeatCount`, `seats[]`, `areas[]`. The embedded SVG is artwork, not the counting source. This code never saves or decodes SVG to invent seats.

```json
{
  "tmsId": "ABCDE", "totalSeatCount": 2, "totalAvailableSeatCount": 1,
  "seats": [
    {"row": 1, "column": 1, "type": "standard", "status": "A", "areaId": "1"},
    {"row": 1, "column": 2, "type": "standard", "status": "R", "areaId": "1"}
  ],
  "areas": [{"id": "1", "ticketInfo": [
    {"desc": "Adult", "price": "20.00", "fee": "3.00", "admissionsPerTicket": 1}
  ]}]
}
```

Observed statuses: `A`/`H` available, `R` reserved/held, `O`/`X` non-sale. Unknown statuses or duplicate physical row/column positions fail validation. Match seats to areas by area ID/code, then use an unambiguous adult/base price. Do not multiply an unknown rate or count by zero to disguise missing data.

Non-2xx bodies may be error arrays. `PerformanceSoldOut` permits exact-history fallback; `GeneralAdmissionShowtimeError` means no assigned seat map is available from this adapter; `GeometryNotFound` means missing map geometry. HTTP 403/429 stops the source client. HTTP 408/500/502/503/504 or network errors have one bounded immediate retry; unknown maps get a later second attempt, and any still unknown except general admission get a third attempt. Generic errors are not sold-out evidence.

## Output Contract

`latest.json` is scoped to one movie/date/mode/ZIP scope. Its coverage reports whether the configured sweep completed, not that all US theatres exist in the feed. Each seat record carries its own `checkedAt`, because a large or resumed batch spans a time window. `checkedAt` at report level is completion time, not proof that every seat was fetched at that exact instant.

Counting policy version 3 uses `verified`, `provider-reconciled`, `count-agreement`, `soldout-estimate` and `unknown`. The first provider reconciliation rule requires matching availability and valid capacity no larger than the map. Remove explicitly non-sale positions before inferring additional excluded R positions from a capacity gap; do not assume all R positions are blocked or sold. Preserve `rawMap` and the correction basis. Reconciled per-category identities are unknown; do not assign exclusions to particular seat labels or categories without evidence.

The second rule accepts reserved-count agreement (`provider total - provider available == map R`) when provider capacity can contain observed available plus R. Non-sale O/X records never contribute bookings or gross. Provider-estimated capacity and observed map availability remain separate: preserve `unmappedCapacity` and warnings, not invented missing seat identities or availability. A Lake Charles-style map with 123 A, 12 O, zero R and provider 135/135 has zero booked; Roanoke-style provider 92/90 and map 84 A + 2 R has two reserved/held, with six unmapped capacity positions flagged. Such maps cannot establish verified capacity for sold-out history.

Only verified or provider-reconciled exact-show capacity supports future sold-out estimates. Unknown/unreconciled maps never contribute capacity, booked counts, occupancy or gross. Mixed-area pricing with unidentified implicit exclusions cannot support gross, except an adjusted count of zero has zero gross. `recalculate_only` upgrades saved aggregates without fetching maps and preserves source timestamps. Older map-derived records are reconciled or excluded when imported into the updated viewer.
