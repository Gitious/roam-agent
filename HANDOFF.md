# Roam Agent — Operational Handoff

Status as of 2026-05-17 (demo day). The Plan Trip flow is **verified working
end-to-end** on the deployed worker `roam-agent`. This doc captures the
runtime state that is *not* in code, so anyone picking up `main` can operate it.

## Capabilities (src/index.ts)
- `ping` — health check
- Tools: `planTrip`, `rerouteForCondition`, `packingListFor`, `scenicDetours`, `restaurantsFor` (Pod A brain)
- Webhooks: `onPlanTripButton` (Plan Trip button → itinerary), `onWeatherAlert` (severe weather → reroute)
- Syncs: `weatherSync` (15m, OpenWeather + NWS), `placesSync` (6h, Claude web_search POIs)

## Required environment (see `.env.example`)
Set on the worker with `ntn workers env set KEY=VALUE`:
- `ANTHROPIC_API_KEY`, `NOTION_API_TOKEN`, `OPENWEATHER_API_KEY` (secrets)
- `TRIPS_DATA_SOURCE_ID=6f6defae-325d-4406-b932-58990e948161` — **required**;
  `weatherSync`/`placesSync` throw without it (Pod A PR #9 hardening).
- `ROAM_MODEL_OVERRIDE=claude-haiku-4-5` — forces all Claude calls to Haiku
  and bypasses the Sonnet fallback (~3x cheaper; set for the demo).

## Notion setup (not in code)
`NOTION_API_TOKEN` is an internal **Connection** named "roam-agent". A
Connection only sees databases **explicitly shared with it**. Trips,
Itinerary Days, and Packing Lists must each be shared via the DB's
••• → Connections → Add connections. (Webhook/sync capabilities are not
platform-pre-authenticated, so they rely on this token.)

## Deploy & verify
```sh
npm run check && npx vitest run        # 87 pass / 14 skipped (API-gated)
ntn workers deploy                     # Pod B owns deploy
ntn workers exec ping
ntn workers webhooks list              # get the onPlanTripButton URL (secret path)
# Smoke: POST seed/button_payload_capture.json to the onPlanTripButton URL
ntn workers sync status --no-watch     # weatherSync + placesSync should be HEALTHY
ntn workers runs logs <runId>          # inspect a run
```

## Verified behavior
- Button → 3 itinerary + N packing pages, rich bodies, back-relations,
  populated columns, embedded reroute-JSON. Idempotent (re-click replaces).
- Destination fix: empty Destinations relation → titles parsed
  (`enrichBriefDestinations`) so `planTrip` gets real endpoints
  (SF → Page → Bryce, no invented route).
- Weather alert → day page reroute (strikethrough + new stop + callout).
- Haiku end-to-end ≈ 69s/run, ≈ $0.15–0.20/run.

## Known issues / follow-ups (Pod A unless noted)
- Anthropic returns transient **HTTP 529 "Overloaded"**; one retry succeeds.
  Failure is fail-safe (prior itinerary stays). Pre-generate before demos.
- No prompt caching (`cacheRead:0`) — adding it would cut repeat cost ~5–10x.
- `planTrip` quality varies on Haiku; Pod A's Haiku-hardening PR was folded
  into `main` (PR #9). Switch back to Sonnet by unsetting
  `ROAM_MODEL_OVERRIDE` if quality matters more than cost.
- Custom-Agent `planTripTool` path calls `parseTripPage` directly, so it
  does not get the title-based destination enrichment (only the webhook /
  sync paths via `getTripById` do). Pod A could move enrichment into the
  parser to cover all paths.

## Git
`main` contains all Pod A + Pod B work (PRs #4–#9). Pod B branch:
`pod-b-surface` (content-identical to `main`).
