# Roam Agent — Master Spec (v2)

**Notion Developer Platform Hackathon — Demo Sunday May 17, 2026, 12:00 PM PT**

Single source of truth. 11 sections delimited with `---`, each titled with its target filename. Drop each section into `/spec/<filename>.md` in the repo, or keep as one file. Coding agents read this whole file as context.

---

## /spec/CURRENT_STATE.md

STATUS: v2 • Source of truth above all other spec files

### Team
- **Varun** = Pod A "Brain & Tools." Works on Laptop 1. Cognisos workspace CLI is 403'd — does not need CLI. Writes code, pushes to git, never deploys.
- **Iman** = Pod B "Surface & Syncs." Works on Laptop 2 (Varun's spare, signed into her personal Notion). CLI works. Owns all deploys, all Notion DB setup, all integration.

### Workspace
**Demo workspace:** iman maknojia's Space (her personal Notion). All 4 manual DBs and the Custom Agent live here. Cognisos is not used.

### GitHub
- **Repo:** `github.com/VARUNMENON/roam-agent` (private, owned by Varun's account). Both laptops push/pull, both signed into Varun's GitHub.
- **Branches:**
  - `main` — only what's deployed
  - `pod-a-brain` — Varun's working branch
  - `pod-b-surface` — Iman's working branch
- **Merge to main only at integration gates.**

### Already done
- ✅ Iman: ntn CLI installed, authenticated, worker scaffolded at `~/roam-agent`
- ✅ `sayHello` worker has been **deleted** (was misnamed)
- ⏳ Redeploy under correct name `roam-agent` is the next step
- ⏳ Everything else

### Worker name
`roam-agent` (singular). The `workers.json` config file may need cleanup before redeploy — see setup.md.

### Capabilities to register (final)
- **Tools (5):** `planTrip`, `rerouteForCondition`, `packingListFor`, `scenicDetours`, `restaurantsFor`
- **Smoke tool:** `ping`
- **Syncs (2):** `weatherSync` (15m), `placesSync` (6h)
- **Webhooks (2):** `onPlanTripButton`, `onWeatherAlert`
- **Custom Agent:** "Roam Agent" in workspace, bound to the 5 tools

---

## /spec/README.md

STATUS: v2

### Pitch
A Notion-native trip companion that builds your itinerary, watches the world, and rewrites the plan when things change.

### Tagline
*Every trip planner gives you an itinerary. This one keeps it alive.*

### Five locked decisions
1. All four Notion primitives used naturally (Workers, Syncs, Tools, Webhooks)
2. Road trip primary, flights stretch
3. Live reroute is the wow moment
4. Pet + dietary tailoring is the differentiator
5. Web search vendor = Tavily (1000 free credits/month, no card)

### Demo floor
- Real trip brief in iman maknojia's Space → click Plan Trip → 3-day itinerary with packing lists (human + dog), restaurant picks, Maps URL in Notion within 30s
- Trigger weather alert webhook → Day 2's outdoor stop replaced with indoor alternative within 15s, annotated with reasoning
- Custom Agent answers a follow-up: "what should we see between Page and Bryce that's dog-friendly?" with 3 picks citing Reddit and Google reviews

### Cut list (in priority order — drop only if behind)
1. Notion cover image generation
2. scenicDetours dog-friendly filter
3. Reddit quote sourcing (fall back to Yelp + Places)
4. Pet packing list (keep human)
5. Live OpenWeather poll (hard-code staged alert)
6. Traffic Sync (static drive times)
7. Custom Agent / WOW #3 entirely

### Non-negotiable floor
Real trip brief → Plan Trip button → real Sonnet 4.6 call → ItineraryDays written to Notion in <60s. Everything else is bonus.

---

## /spec/architecture.md

STATUS: v2

### Component diagram

```
┌─── iman maknojia's Space (Notion) ─────────────────────────────┐
│                                                                 │
│  MANUAL DBs (Iman creates in UI):                              │
│   • Trips             — has "Plan Trip" Button (Send webhook)  │
│   • Itinerary Days    — child pages per day                    │
│   • Packing Lists     — items checked off                      │
│   • Pet Profiles      — Buddy lives here                       │
│                                                                 │
│  MANAGED SYNC DBs (worker creates on deploy):                  │
│   • Weather Sync      — alerts + forecasts                     │
│   • Places Sync       — POI cache + hours                      │
│                                                                 │
│  CUSTOM AGENT "Roam Agent" — bound to 5 tools                  │
└──────────────────────────┬──────────────────────────────────────┘
                           │
              roam-agent worker (single src/index.ts)
                           │
  ┌─tools──────────────┐ ┌─webhooks─────────┐ ┌─syncs────────┐
  │ planTrip           │ │ onPlanTripButton │ │ weatherSync  │
  │ rerouteForCondition│ │ onWeatherAlert   │ │ placesSync   │
  │ packingListFor     │ └──────────────────┘ └──────────────┘
  │ scenicDetours      │
  │ restaurantsFor     │
  │ ping (smoke)       │
  └────────────────────┘
                           │
       ┌──────────┬────────┴────────┬─────────────┐
       ▼          ▼                 ▼             ▼
   Anthropic   Google Maps        Yelp         Tavily
   (Sonnet 4.6 (Routes+Places    Fusion      Search API
    + Haiku 4.5) +Geocoding)     (dietary)   (Reddit/web)
                                              + OpenWeather
                                              + NWS alerts
```

### Sequence A — Plan Trip (WOW #1)

```
User clicks Plan Trip button (Trips DB)
  → Notion sends POST to onPlanTripButton webhook URL
  → Worker handler:
      1. Parse trip page ID from payload (defensive parser)
      2. Fetch full Trip row via notion.pages.retrieve()
      3. Call planTrip(brief) — pure fn from src/brain/
         ├─ Google Routes API (traffic-aware ETAs)
         ├─ Google Places API (POIs near each stop)
         ├─ OpenWeather One Call (forecast per day)
         ├─ Yelp Fusion (restaurants with dietary attrs)
         └─ Tavily (Reddit qualitative snippets)
      4. Claude Sonnet 4.6 (structured output) synthesizes
      5. Parallel Haiku 4.5 calls: packingListFor(human) +
         packingListFor(pet) per traveler/pet
      6. Write to Notion:
         - N Itinerary Day pages under Trip
         - M Packing List pages (one per traveler/pet)
         - Restaurant blocks in each day
         - Maps URL in each day
  → Total: <30s p50
```

### Sequence B — Live Reroute (WOW #2)

```
weatherSync polls OpenWeather alerts every 15min
  OR external POST to onWeatherAlert webhook (manual demo trigger)
  → If severity ≥ "Severe":
      1. Read affected ItineraryDay from Notion
      2. Read alternative stops from Places Sync DB
      3. Call rerouteForCondition(day, alert, alternatives) — pure fn
         → Sonnet 4.6 mutates one stop, annotates reasoning
      4. Update Notion page in place (strikethrough old, insert new)
      5. Add "Rerouted at HH:MM" annotation block
  → Total: <15s
```

### Sequence C — Custom Agent (WOW #3)

```
User opens "Roam Agent" Custom Agent
  → "what should we see between Page and Bryce that's dog-friendly?"
  → Agent's LLM picks tool: scenicDetours
  → Worker calls scenicDetours({from, to, maxDetourMiles, interests, dogFriendly})
      ├─ Google Places text search ("dog friendly hiking near route")
      └─ Tavily search ("best dog-friendly stops Page Bryce reddit")
  → Haiku 4.5 ranks + summarizes (each pick cites a review snippet)
  → Returns 3 ScenicDetour objects
  → Custom Agent renders bullets in panel
```

### TypeScript interfaces — `src/shared/types.ts`

```typescript
export type Dietary = "vegetarian"|"vegan"|"gluten_free"|"halal"|"kosher"|"dairy_free";
export type StopCategory = "scenic"|"meal"|"hotel"|"vet"|"park"|"fuel"|"coffee"|"activity";

export interface GeoPoint {
  name: string;
  lat: number;
  lng: number;
}

export interface Traveler {
  name: string;
  age?: number;
  dietary?: Dietary[];
  mobility?: "easy" | "moderate" | "strenuous";
}

export interface PetProfile {
  name: string;
  species: "dog" | "cat" | "other";
  breed?: string;
  weightLb: number;
  ageYears?: number;
  diet?: string;
  medications?: string[];
  vetContact?: string;
}

export interface TripBrief {
  id: string;                    // Notion page ID
  title: string;
  startDate: string;             // ISO date
  endDate: string;
  travelers: Traveler[];
  pets: PetProfile[];
  transportMode: "car" | "flight" | "mixed";
  vehicle?: string;
  origin: GeoPoint;
  destinations: GeoPoint[];
  interests: string[];
  dietary: Dietary[];
  notes?: string;
}

export interface Stop {
  id: string;
  name: string;
  category: StopCategory;
  lat: number;
  lng: number;
  arriveTime: string;          // ISO
  durationMinutes: number;
  reason: string;
  petFriendly: boolean;
  placeId?: string;
  url?: string;
}

export interface WeatherAlert {
  source: "openweather" | "nws" | "manual";
  severity: "advisory" | "watch" | "warning";
  event: string;
  description: string;
  startsAt: string;
  endsAt: string;
  affectedArea: string;
}

export interface ItineraryDay {
  dayNumber: number;
  date: string;
  startLocation: string;
  endLocation: string;
  stops: Stop[];
  driveTimeMinutes: number;
  driveTimeWithTrafficMinutes: number;
  weatherSummary: string;
  weatherAlerts: WeatherAlert[];
  mapsUrl: string;
  notes?: string;
}

export interface PackingItem {
  name: string;
  quantity: number;
  reason: string;
  category: "clothing"|"toiletries"|"electronics"|"docs"|"food"|"safety"|"pet_supply";
}

export interface PackingList {
  forTravelerId: string;
  category: "human" | "pet";
  items: PackingItem[];
  generatedAt: string;
}

export interface RestaurantPick {
  name: string;
  yelpId?: string;
  googlePlaceId?: string;
  rating: number;
  reviewCount: number;
  dietaryFlags: string[];
  whyWePickedIt: string;
  redditQuote?: string;
  address: string;
  mapsUrl: string;
}

export interface ScenicDetour {
  name: string;
  detourMiles: number;
  estDurationMinutes: number;
  reason: string;
  reviewSnippet?: string;
  source: "google_places" | "reddit" | "yelp" | "synthesized";
  mapsUrl: string;
}

export interface RerouteEvent {
  tripId: string;
  affectedDay: number;
  trigger: WeatherAlert | { type: "place_closure"|"traffic"; detail: string };
  oldStop: Stop;
  newStop: Stop;
  reasoning: string;
  triggeredAt: string;
}

// Frozen function signatures
export type PlanTripFn = (brief: TripBrief) => Promise<{
  days: ItineraryDay[];
  packingLists: PackingList[];
  restaurants: RestaurantPick[][];   // restaurants[i] = picks for day i
}>;

export type RerouteFn = (
  day: ItineraryDay,
  alert: WeatherAlert,
  alternatives: Stop[]
) => Promise<RerouteEvent>;
```

### 10 Architectural Decisions

1. **Single Worker.** One `src/index.ts` registers everything. One deploy command.
2. **Model split.** Sonnet 4.6 (`claude-sonnet-4-6`, fallback `claude-sonnet-4-5`) for planTrip, rerouteForCondition, restaurantsFor, scenicDetours. Haiku 4.5 (`claude-haiku-4-5`) for packingListFor (parallel per traveler/pet) and dietary filtering.
3. **Syncs create managed DBs.** Trips/Days/PackingLists/Pets are manual in UI. Weather Sync and Places Sync are worker-managed via `worker.database({ type: "managed" })`. planTrip reads sync DBs via `notion.dataSources.query()`.
4. **Road trip primary; flights stretch.** No TSA wait-time data in MVP.
5. **Tavily for web search.** Sub-second, no card, 1000 free credits/month. Brave fallback. Claude built-in `web_search` last resort.
6. **Restaurant pipeline.** Yelp Fusion primary with dietary attributes. Google Places cross-reference. Tavily for Reddit qualitative snippets. Claude merges to 3 RestaurantPick objects/day with cross-source justification.
7. **Pet-friendly stops.** Google Places text search with "dog friendly"/"pet friendly" near route polyline. Haiku 4.5 filters reviews for confirmation cues.
8. **Unified planning brain.** `planTrip` is a pure function in `src/brain/`. Called by both `worker.tool("planTrip")` and `worker.webhook("onPlanTripButton")`.
9. **Weather alerts: polled, not real-time webhook.** `worker.sync("weatherSync", { schedule: "15m" })` polls OpenWeather + NWS. `worker.webhook("onWeatherAlert")` exposed for manual demo trigger via curl.
10. **Notion file uploads: stretch only.** No cover image in critical path. Static Unsplash URL if needed for visuals.

---

## /spec/demo-spec.md

STATUS: v2

### Pre-flight (T-15 min)
- [ ] Iman's laptop on demo screen, full screen Notion, "Roam Agent Demo" page open
- [ ] Wifi solid, phone hotspot ready
- [ ] Trips DB has one seeded brief (SF→Page→Bryce, Buddy, vegetarian+GF)
- [ ] Side terminal: `ntn workers runs logs --follow`
- [ ] `seed/fallback_itinerary.json` ready as backup
- [ ] `seed/alert_thunderstorm.json` ready to curl
- [ ] All 6+ secrets verified: `ntn workers env list`
- [ ] All capabilities registered: `ntn workers list` shows roam-agent
- [ ] Custom Agent "Roam Agent" bound to 5 tools, test prompt verified
- [ ] Stopwatch ready
- [ ] Backup video recorded during rehearsal 2

### 90-second script

| t | Speaker | Action |
|---|---------|--------|
| 0:00 | V | "Every AI trip planner gives you an itinerary. The problem: travel doesn't sit still. Weather changes. Roads close. Your dog needs a vet. *Roam Agent* is the first trip planner that lives inside Notion and rewrites itself when conditions change." |
| 0:10 | I | Show Trips DB, point to seeded row. "SF to Page to Bryce, 3 days, two adults, one dog named Buddy, vegetarian and gluten-free." |
| 0:18 | I | Click **Plan Trip** button. "Webhook firing. Routes, Places, Weather, Yelp, Reddit calling in parallel through Claude Sonnet 4.6." |
| 0:25 | I | Logs stream in side pane. Itinerary Days appearing in workspace. |
| 0:40 | I | Open Day 2 page. Show: stops in order with reasoning, drive time with traffic, weather summary, Maps URL, child Packing List relations. "30 seconds. Real APIs. No mock data." |
| 0:50 | V | Pivot — terminal. `curl -X POST <webhook-url> -d @seed/alert_thunderstorm.json` |
| 0:55 | V | "Severe Thunderstorm Warning just dropped for Bryce Canyon, 2-6pm. Day 2 has us hiking the rim." |
| 1:00 | V | Day 2 page updates LIVE. Navajo Loop stop turns strikethrough. New stop appears: "Bryce Canyon Visitor Center." Annotation: *"Rerouted at HH:MM — Severe Thunderstorm Warning, NWS. Replaced Navajo Loop with Visitor Center exhibits and Ruby's Inn lunch."* |
| 1:12 | V | **"Every trip planner gives you an itinerary. This one keeps it alive."** |
| 1:20 | I | Open Roam Agent Custom Agent in sidebar. Type: "what should we see between Page and Bryce that's dog-friendly?" |
| 1:25 | I | Agent invokes scenicDetours. Returns 3 picks: Horseshoe Bend (paved, leashed dogs OK, Reddit quote), Glen Canyon Dam viewpoint, Kanab town square. |
| 1:30 | V | "Notion is the surface. Claude is the brain. Workers is the glue. Thanks." |

### Out of scope
Booking, payments, live flight tracking, native mobile app, real-time GPS, chat outside Notion.

### Failure-mode fallbacks
| Wow | Failure | Fallback |
|---|---|---|
| #1 | planTrip times out (>30s) | Open the cached "Demo (cached)" Trip row — already has full itinerary written |
| #1 | Webhook 502/503 | Run `ntn workers exec planTrip -d <brief>` in terminal; show JSON, then write to Notion manually |
| #2 | Reroute fails | Run from terminal: `ntn workers exec rerouteForCondition -d @seed/alert_thunderstorm.json`; show JSON |
| #2 | Notion update fails | Show the RerouteEvent JSON; narrate what would have changed |
| #3 | Custom Agent doesn't pick the tool | Pre-rehearsed phrasing: "Use the scenicDetours tool to suggest stops between Page and Bryce that are dog-friendly" |
| #3 | Custom Agent errors | `ntn workers exec scenicDetours -d '{...}'` in terminal |
| Total fail | Nothing works | Play the rehearsal video |

---

## /spec/work-tree.md

STATUS: v2

### Streams

| ID | Stream | Pod | Output | Test |
|----|--------|-----|--------|------|
| S1 | Worker rename + initial deploy | B | `roam-agent` worker live, 3 capabilities (ping + 2 webhook stubs) | `ntn workers exec ping` returns OK |
| S2 | GitHub repo + spec drop | B | Repo created, spec/ and seed/ pushed to main, both branches exist | Varun can clone successfully |
| S3 | API keys provisioned | V | 6 keys handed to Iman; she sets via `ntn workers env set` | `ntn workers env list` shows 6+ entries |
| S4 | Notion DBs in workspace | B | 4 manual DBs created and shared with worker connection | DB IDs noted in `seed/db_ids.json` |
| S5 | Button payload captured | B | `seed/button_payload_capture.json` exists with real JSON | Parser correctly extracts trip page ID |
| S6 | Types frozen | A | `src/shared/types.ts` matches architecture.md exactly | TS compiles with no errors |
| S7 | planTrip pure function + tests | A | `src/brain/planTrip.ts` + 3 unit tests (fixtures from seed/) | All 3 tests pass; output schema valid |
| S8 | rerouteForCondition + tests | A | `src/brain/rerouteForCondition.ts` + 2 unit tests | Both tests pass |
| S9 | Tool registrations (5 tools) | A | `src/tools/*.ts` exports for index.ts | Each tool callable via `ntn workers exec` |
| S10 | Notion writes module | B | `src/surface/notionWrites.ts` with getTripById, createItineraryDay, createPackingList | Integration test writes one fake day |
| S11 | onPlanTripButton handler | B | `src/surface/onPlanTripButton.ts` wired to parse → planTrip → writes | End-to-end test: click button → see Notion rows in <60s |
| S12 | Weather + Places syncs | B | `src/syncs/*.ts` create managed DBs, populate on schedule | `ntn workers sync trigger weatherSync` writes rows |
| S13 | Reroute end-to-end | B | onWeatherAlert handler → rerouteForCondition → update Notion | curl staged alert → Day 2 mutates in Notion |
| S14 | Custom Agent provisioning | B | "Roam Agent" agent in workspace with all 5 tools bound | Test prompt invokes scenicDetours successfully |
| S15 | Rehearsals × 3 + polish | V+I | 3 timed runs with stopwatch, backup video recorded | All 3 runs under 95s, no fail in last 2 |

### Integration gates

1. **Gate 1 — Types signed.** Pod A pushes `src/shared/types.ts`. Pod B reviews verbally, merges to main.
2. **Gate 2 — planTrip works locally.** Pod A unit tests green with real Sonnet 4.6 call. Push to `pod-a-brain`.
3. **Gate 3 — End-to-end button → Notion writes.** Pod B pulls planTrip into main, deploys, configures Plan Trip button webhook, clicks button, sees ItineraryDays in Notion. <60s.
4. **Gate 4 — Reroute end-to-end.** Curl onWeatherAlert with staged alert payload, see Day 2 mutated in Notion.
5. **Gate 5 — Custom Agent end-to-end.** "Roam Agent" Custom Agent invokes scenicDetours, returns picks in panel.
6. **Gate 6 — Rehearsal green.** 3 timed end-to-end runs, all under 95s, no fail in the last 2.

After Gate 6: code freeze.

---

## /spec/two-pod-division.md

STATUS: v2

### Pod assignments

| Pod | Human | Laptop | CLI? | Workspace |
|---|---|---|---|---|
| A — Brain & Tools | Varun | Laptop 1 | No (Cognisos 403) | n/a |
| B — Surface & Syncs | Iman | Laptop 2 | Yes | iman maknojia's Space |

### Directory ownership

```
roam-agent/
├── src/
│   ├── index.ts                    ← Pod B (Iman)
│   ├── shared/
│   │   ├── types.ts                ← Pod A authors; Pod B imports
│   │   └── notion-client.ts        ← Pod B
│   ├── brain/                      ← Pod A (Varun)
│   │   ├── planTrip.ts
│   │   ├── rerouteForCondition.ts
│   │   └── prompts.ts
│   ├── tools/                      ← Pod A
│   │   ├── planTripTool.ts
│   │   ├── rerouteForConditionTool.ts
│   │   ├── packingListForTool.ts
│   │   ├── scenicDetoursTool.ts
│   │   └── restaurantsForTool.ts
│   ├── surface/                    ← Pod B
│   │   ├── onPlanTripButton.ts
│   │   ├── onWeatherAlert.ts
│   │   ├── parseButtonPayload.ts
│   │   ├── notionWrites.ts
│   │   └── mapsUrlBuilder.ts
│   └── syncs/                      ← Pod B
│       ├── weatherSync.ts
│       └── placesSync.ts
├── tests/
│   ├── brain/                      ← Pod A
│   └── surface/                    ← Pod B
├── seed/                           ← Pod B owns fixtures; Pod A reads
├── spec/                           ← shared, read-only
└── workers.json                    ← Pod B only
```

### Frozen contract
- `src/shared/types.ts` — Pod A authors. Any change requires Pod B sign-off (verbal across the table).
- `planTrip(brief) => Promise<{days, packingLists, restaurants}>` — Pod A signature, Pod B caller.
- `rerouteForCondition(day, alert, alternatives) => Promise<RerouteEvent>` — same.
- Capability names + tool registration signatures live in `src/tools/` (Pod A). Pod B imports and registers in `src/index.ts`.

### Stub protocol
- **Pod B stubs Pod A:** before `planTrip` exists, Pod B uses `seed/fallback_itinerary.json` as the return value to test Notion writes end-to-end.
- **Pod A stubs Pod B:** Pod A functions return plain JS objects. No Notion writes from Pod A.

### Conflict-prevention
- No cross-directory edits.
- Branch discipline: Varun → `pod-a-brain`, Iman → `pod-b-surface`. Merges to `main` only at gates.
- Iman owns `ntn workers deploy`. Always. Varun never deploys.
- Separate Anthropic keys: Pod B uses `ANTHROPIC_API_KEY`, Pod A uses `ANTHROPIC_API_KEY_A` locally in `.env`.
- Sync verbally every 30 min — you're across the table.

---

## /spec/setup.md

STATUS: v2

### Iman — Laptop 2

```bash
cd ~/roam-agent
ls -la

# 1. Clean up the y/ subfolder if files are still nested there
[ -d y ] && (mv y/* y/.[!.]* . 2>/dev/null; rmdir y)

# 2. Clean stale workers.json if redeploy fails with WorkerNotFound
cat workers.json    # check if it references sayHello
rm workers.json     # safe to delete; deploy regenerates it

# 3. Replace src/index.ts with the minimal scaffold (see below)

# 4. Clean deploy under correct name
ntn workers deploy
# When prompted "Worker name", type: roam-agent

ntn workers list                      # should now show roam-agent
ntn workers webhooks list             # copy onPlanTripButton URL — save it
ntn workers exec ping
# → should return { ok: true, at: "..." }

# 5. Initialize git + push to GitHub
git init -b main 2>/dev/null || true
cat > .gitignore <<'EOF'
node_modules/
.env
.env.local
dist/
.DS_Store
EOF
git add .
git commit -m "Scaffold + ping + webhook stubs deployed as roam-agent"

# Create repo at github.com/new (VARUNMENON/roam-agent, private, no README)
git remote add origin git@github.com:VARUNMENON/roam-agent.git
git push -u origin main

git checkout -b pod-a-brain && git push -u origin pod-a-brain
git checkout -b pod-b-surface main && git push -u origin pod-b-surface

# 6. Drop spec docs + seed files
mkdir -p spec seed
# paste spec sections into spec/<name>.md
# paste seed/fallback_itinerary.json + seed/alert_thunderstorm.json
git checkout main
git add spec seed
git commit -m "Add spec + seed"
git push origin main
git checkout pod-b-surface
git merge main
git push origin pod-b-surface
```

### Iman's `src/index.ts` minimal scaffold

```typescript
import { Worker } from "@notionhq/workers";
import { j } from "@notionhq/workers/schema-builder";

const worker = new Worker();

worker.tool("ping", {
  title: "Ping",
  description: "Smoke test",
  schema: j.object({}),
  execute: async () => ({ ok: true, at: new Date().toISOString() }),
});

worker.webhook("onPlanTripButton", {
  title: "Plan Trip Button",
  description: "Notion DB Button → Send webhook fires here",
  execute: async (events) => {
    for (const e of events) {
      console.log("onPlanTripButton received:", JSON.stringify(e.body));
    }
  },
});

worker.webhook("onWeatherAlert", {
  title: "Weather Alert",
  description: "External or polled alert fires here",
  execute: async (events) => {
    for (const e of events) {
      console.log("onWeatherAlert received:", JSON.stringify(e.body));
    }
  },
});

export default worker;
```

### Varun — Laptop 1 (in parallel)

```bash
# 1. Get API keys (browser tabs in parallel)
#    - console.anthropic.com → 2 keys ("roam-a-varun", "roam-b-iman")
#    - console.cloud.google.com → new project "roam-agent" →
#      enable Routes API + Places API (New) + Geocoding API +
#      enable billing ($300 trial credit on new accts) →
#      create API key, restrict to those 3 APIs
#    - openweathermap.org → API keys → create + subscribe One Call 3.0
#    - business.yelp.com/data/products/fusion → create app, copy API key
#    - tavily.com → sign up, copy key (no card)

# 2. Once Iman pushed initial commit:
mkdir ~/roam-agent && cd ~/roam-agent
git clone git@github.com:VARUNMENON/roam-agent.git .
git checkout pod-a-brain
npm install

# 3. Local .env for testing planTrip on Pod A's laptop
echo "ANTHROPIC_API_KEY=<pod-a-varun-key>" > .env

# 4. Hand the other keys to Iman across the table
```

### Iman runs (once keys in hand)

```bash
ntn workers env set ANTHROPIC_API_KEY=<pod-b-iman-key>
ntn workers env set GOOGLE_MAPS_API_KEY=<key>
ntn workers env set OPENWEATHER_API_KEY=<key>
ntn workers env set YELP_API_KEY=<key>
ntn workers env set TAVILY_API_KEY=<key>
ntn workers env set NOTION_API_TOKEN=<from app.notion.com/developers>
ntn workers env list
ntn workers deploy
```

### Iman creates 4 manual Notion DBs in iman maknojia's Space

1. **Trips** (full-page DB):
   - Title
   - Start Date (date), End Date (date)
   - Travelers (rich text), Pets (rich text)
   - Origin (rich text)
   - Destinations (multi-select)
   - Dietary (multi-select: vegetarian, vegan, gluten_free, halal, kosher, dairy_free)
   - Interests (multi-select)
   - Transport (select: car, flight, mixed)
   - **Plan Trip** (Button — configure after deploy: action = Send webhook, URL = `onPlanTripButton` URL)

2. **Itinerary Days**:
   - Title
   - Trip (relation → Trips)
   - Day Number (number), Date (date)
   - Start Location, End Location (rich text)
   - Drive Time Min, Drive Time With Traffic (number)
   - Weather Summary (rich text)
   - Maps URL (url)
   - Notes (rich text)

3. **Packing Lists**:
   - Title
   - Trip (relation → Trips)
   - For (rich text)
   - Category (select: human, pet)
   - Items (rich text — JSON or checklist)

4. **Pet Profiles**:
   - Name (title)
   - Species (select: dog, cat, other)
   - Breed (rich text)
   - Weight Lb, Age Years (number)
   - Diet (rich text)
   - Medications, Vet Contact (rich text)

5. **Share each DB with the Notion API token's connection** (... menu → Connections → Add → roam-agent)

6. **Capture button payload with webhook.site:**
   - Open webhook.site, copy unique URL
   - Edit Plan Trip button → URL = webhook.site URL (temporary)
   - Click Plan Trip on a test row
   - Copy received payload → save as `seed/button_payload_capture.json`
   - Change Plan Trip URL back to real `onPlanTripButton` URL

7. **Create "Roam Agent" Custom Agent** (after tools deployed):
   - Sidebar → + New Agent → name: Roam Agent
   - Tools and access → connect roam-agent worker → enable all 5 tools
   - Instructions: paste from prompts.md Custom Agent block

---

## /spec/platform-recon.md

STATUS: v2 — primary-sourced

### Notion Workers
A worker is a single TypeScript file exporting a Worker instance. Capabilities registered via `worker.tool`, `worker.sync`, `worker.webhook`, `worker.database`.

### Syncs create managed DBs
```ts
const wxDB = worker.database("weatherSync", {
  type: "managed",
  initialTitle: "Weather Sync",
  primaryKeyProperty: "Forecast Key",
  schema: { properties: { /* ... */ } },
});
worker.sync("weatherSync", {
  database: wxDB,
  schedule: "15m",     // "1m" .. "7d", "continuous", "manual"
  execute: async (state) => ({
    changes: [{ type: "upsert", key, properties: { ... } }],
    hasMore: false, nextState: undefined,
  }),
});
```
Modes: `replace` or `incremental`. Pagination via `hasMore` + `nextState`.

### Webhooks
- Returns 202 Accepted immediately; handler runs async
- Throwing `WebhookVerificationError` is non-retriable; other errors retried up to 3x
- 5 consecutive verification failures → webhook blocked; redeploy to reset
- Event shape: `{ deliveryId, method, body, rawBody, headers }`
- Webhook URL pattern: `https://www.notion.so/webhooks/worker/{spaceId}/{workerId}/{uniqueWebhookId}/{webhookName}`

### Tools
```ts
worker.tool("planTrip", {
  title: "Plan Trip",
  description: "Generate a full road-trip itinerary from a Trip page ID. Use when the user requests a new trip plan or clicks the Plan Trip button.",
  schema: j.object({ tripId: j.string().describe("Notion page ID of the Trip") }),
  execute: async ({ tripId }, { notion }) => { /* ... */ },
});
```

### Database Button "Send webhook"
- POST request with database page properties only (not page content)
- Exact payload not publicly documented — **capture at runtime via webhook.site**
- Parser must be defensive: try `event.body.id`, `event.body.page.id`, `event.body.data.id`

### Google Maps Routes API
```http
POST https://routes.googleapis.com/directions/v2:computeRoutes
Content-Type: application/json
X-Goog-Api-Key: <KEY>
X-Goog-FieldMask: routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs

{
  "origin": { "address": "San Francisco, CA" },
  "destination": { "address": "Bryce Canyon, UT" },
  "intermediates": [{ "address": "Page, AZ" }],
  "travelMode": "DRIVE",
  "routingPreference": "TRAFFIC_AWARE_OPTIMAL",
  "departureTime": "2026-05-17T15:00:00Z",
  "units": "IMPERIAL"
}
```

### Google Places API (New)
```http
POST https://places.googleapis.com/v1/places:searchText
X-Goog-FieldMask: places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.googleMapsUri,places.regularOpeningHours,places.id

{ "textQuery": "dog friendly hiking near Page AZ" }
```

### Google Maps URLs (no API key)
```
https://www.google.com/maps/dir/?api=1
  &origin=San+Francisco+CA
  &destination=Bryce+Canyon+UT
  &waypoints=Page+AZ
  &travelmode=driving
```

### OpenWeather One Call 3.0
```
GET https://api.openweathermap.org/data/3.0/onecall?lat={lat}&lon={lon}&exclude=minutely&appid={KEY}&units=imperial
```
1000 calls/day free, card required.

### NWS Alerts (no key)
```
GET https://api.weather.gov/alerts/active?point={lat},{lng}
User-Agent: roam-agent/1.0 (varun@example.com)
```

### Yelp Fusion
```
GET https://api.yelp.com/v3/businesses/search?location=Page,+AZ&categories=restaurants&attributes=vegetarian_friendly,gluten_free_options&sort_by=rating&limit=10
Authorization: Bearer <YELP_API_KEY>
```
Trial: 5,000 calls TOTAL over 30 days. Cache 24h.

### Tavily
```http
POST https://api.tavily.com/search
{
  "api_key": "tvly-...",
  "query": "best dog-friendly stops between Page AZ and Bryce Canyon reddit",
  "search_depth": "basic",
  "max_results": 5,
  "include_domains": ["reddit.com","tripadvisor.com"]
}
```
Free: 1000 credits/month, no card. Basic=1 credit, advanced=2.

### Anthropic Claude — structured outputs GA
```ts
const response = await client.messages.create({
  model: "claude-sonnet-4-6",
  max_tokens: 4096,
  messages: [{ role: "user", content: prompt }],
  output_config: { format: { type: "json_schema", schema: { /* ... */ } } }
});
```
Fallback if 4-6 unavailable: `claude-sonnet-4-5`. Haiku: `claude-haiku-4-5`. Schema compliance is guaranteed by constrained decoding.

---

## /spec/prompts.md

STATUS: v2

### (a) planTrip — Sonnet 4.6

**System:**
> You are the trip-planning brain for Roam Agent. Given a TripBrief, produce a day-by-day road-trip itinerary. Stops must be ordered by traffic-aware drive time, opening hours, and traveler interests. Every stop must include a 1-sentence reason. If pets are in the brief, every day must include at least one pet-friendly outdoor break every 3 hours of driving. Use only the data provided. Return JSON matching the schema exactly.

**User template:**
```
TRIP BRIEF: {{tripBrief}}
ROUTES (with traffic): {{routesData}}
PLACES NEAR EACH STOP: {{placesData}}
WEATHER FORECAST: {{weatherData}}
RESTAURANT CANDIDATES: {{yelpData}}
REDDIT QUOTES: {{tavilyData}}
```

**Schema:** `{ days: ItineraryDay[], packingLists: PackingList[], restaurants: RestaurantPick[][] }`, all required, `additionalProperties: false`.

**Test fixtures (Pod A unit tests):**
1. SF→Page→Bryce 3 days, 2 adults + Buddy, vegetarian+GF → 3 days, ≥1 pet stop/day, no meat-only restaurants
2. 5-day road trip → 5 days
3. Empty pets array → no pet stops required

### (b) rerouteForCondition — Sonnet 4.6

**System:**
> You are the reroute brain. Given an existing ItineraryDay and a trigger, produce a single mutated day with the affected stop replaced and a written reasoning trail. Preserve all other stops. The replacement must be indoors if the trigger is a thunderstorm/snow/severe-wind warning. The reasoning must quote the trigger's source and event type verbatim.

**User template:**
```
DAY: {{day}}
TRIGGER: {{trigger}}
ALTERNATIVE STOPS NEARBY: {{alternatives}}
```

**Schema:** `RerouteEvent`.

### (c) packingListFor — Haiku 4.5

**System:**
> You are the packing-list brain. Generate an exhaustive, no-fluff packing list for the traveler (human or pet). Each item has a 1-sentence reason. Group by category. If pet, include species-specific items (waste bags, collapsible bowl, leash, vaccination record).

**User template:**
```
TRAVELER: {{traveler}}
DESTINATIONS: {{destinations}}
WEATHER FORECAST PER DAY: {{weather}}
ACTIVITIES: {{interests}}
DURATION_DAYS: {{durationDays}}
```

**Schema:** `PackingList`.

### (d) scenicDetours — Sonnet 4.6

**System:**
> You are the detour brain. Given a route segment and traveler interests, suggest 3 scenic detours within the max-detour-miles budget. Each must cite a real review snippet from provided sources. Prioritize dog-friendly options if pets are in brief.

**User template:**
```
SEGMENT: {{from}} → {{to}}
INTERESTS: {{interests}}
MAX DETOUR MILES: {{maxDetourMiles}}
DOG FRIENDLY REQUIRED: {{dogFriendly}}
GOOGLE PLACES CANDIDATES: {{places}}
REDDIT QUOTES: {{tavilyData}}
```

**Schema:** `ScenicDetour[]`.

### (e) restaurantsFor — Sonnet 4.6

**System:**
> You are the restaurant-pick brain. Given a location, dietary restrictions, Yelp results, and Reddit snippets, return 3 picks. Cross-reference Yelp and Google Places for credibility. Cite a Reddit quote when available. Filter strictly on dietary — if vegetarian, never recommend a steakhouse even if their salad is great.

**User template:**
```
LOCATION: {{location}}
DIETARY: {{dietary}}
YELP RESULTS: {{yelp}}
REDDIT SNIPPETS: {{tavilyData}}
GOOGLE PLACES: {{places}}
```

**Schema:** `RestaurantPick[]`.

### Custom Agent "Roam Agent" instructions

> You are Roam Agent, a travel companion living in Notion. You help plan and adapt road trips. When the user asks about an upcoming trip, use `planTrip` with the Trip page ID. When they ask about a specific day or place suggestion, use `scenicDetours` or `restaurantsFor` with the relevant constraints. When they describe a change in conditions (weather, closures), use `rerouteForCondition`. Always cite which tool you used and quote one specific reason per recommendation.

---

## /spec/seed-data.md

STATUS: v2

### Seeded Trip brief (one row in Trips DB)

```json
{
  "title": "SF → Page → Bryce Canyon Road Trip",
  "startDate": "2026-05-17",
  "endDate": "2026-05-19",
  "travelers": [
    { "name": "Varun", "dietary": ["vegetarian"] },
    { "name": "Iman", "dietary": ["gluten_free"] }
  ],
  "pets": [
    { "name": "Buddy", "species": "dog", "breed": "Golden Retriever", "weightLb": 40, "ageYears": 4 }
  ],
  "transportMode": "car",
  "vehicle": "Tesla Model Y",
  "origin": { "name": "San Francisco, CA", "lat": 37.7749, "lng": -122.4194 },
  "destinations": [
    { "name": "Page, AZ", "lat": 36.9147, "lng": -111.4558 },
    { "name": "Bryce Canyon, UT", "lat": 37.5930, "lng": -112.1871 }
  ],
  "interests": ["hiking", "photography", "easy access to coffee"],
  "dietary": ["vegetarian", "gluten_free"]
}
```

### Pre-computed fallback itinerary (`seed/fallback_itinerary.json`)

```json
{
  "days": [
    {
      "dayNumber": 1, "date": "2026-05-17",
      "startLocation": "San Francisco, CA", "endLocation": "Page, AZ",
      "stops": [
        { "name": "Bay Bridge departure", "category": "scenic", "petFriendly": true, "reason": "iconic kickoff" },
        { "name": "Tehachapi Loop overlook", "category": "scenic", "petFriendly": true, "reason": "leg-stretch + railroad photography" },
        { "name": "Barstow Station vegetarian wrap", "category": "meal", "petFriendly": true, "reason": "vegetarian options confirmed" },
        { "name": "Hoover Dam quick walk", "category": "scenic", "petFriendly": true, "reason": "engineering marvel, Buddy can walk" },
        { "name": "Lake Powell Resort, Page AZ", "category": "hotel", "petFriendly": true, "reason": "pet-friendly room confirmed" }
      ],
      "driveTimeMinutes": 660, "driveTimeWithTrafficMinutes": 720,
      "weatherSummary": "Sunny 70–85°F", "weatherAlerts": [],
      "mapsUrl": "https://www.google.com/maps/dir/?api=1&origin=San+Francisco+CA&destination=Page+AZ&waypoints=Tehachapi+CA|Barstow+CA|Hoover+Dam"
    },
    {
      "dayNumber": 2, "date": "2026-05-18",
      "startLocation": "Page, AZ", "endLocation": "Bryce Canyon, UT",
      "stops": [
        { "name": "Horseshoe Bend overlook", "category": "scenic", "petFriendly": true, "reason": "paved, leashed dogs OK" },
        { "name": "Antelope Canyon rim viewing", "category": "activity", "petFriendly": true, "reason": "iconic" },
        { "name": "Kanab - Sego Restaurant", "category": "meal", "petFriendly": true, "reason": "vegetarian + GF menu" },
        { "name": "Navajo Loop trailhead (Bryce rim)", "category": "activity", "petFriendly": false, "reason": "afternoon hike" },
        { "name": "Best Western Plus Ruby's Inn", "category": "hotel", "petFriendly": true, "reason": "pet fee waived" }
      ],
      "driveTimeMinutes": 165, "driveTimeWithTrafficMinutes": 180,
      "weatherSummary": "Morning sun, afternoon scattered thunderstorms possible",
      "weatherAlerts": [],
      "mapsUrl": "https://www.google.com/maps/dir/?api=1&origin=Page+AZ&destination=Bryce+Canyon+UT&waypoints=Horseshoe+Bend|Kanab+UT"
    },
    {
      "dayNumber": 3, "date": "2026-05-19",
      "startLocation": "Bryce Canyon, UT", "endLocation": "Bryce Canyon",
      "stops": [
        { "name": "Sunrise Point", "category": "scenic", "petFriendly": true, "reason": "best sunrise photo in the park" },
        { "name": "Mossy Cave Trail", "category": "activity", "petFriendly": true, "reason": "only Bryce trail dogs allowed on" },
        { "name": "Bryce Canyon Coffee Co.", "category": "coffee", "petFriendly": true, "reason": "matches interests" }
      ],
      "driveTimeMinutes": 40, "driveTimeWithTrafficMinutes": 45,
      "weatherSummary": "Clear 55–70°F", "weatherAlerts": [],
      "mapsUrl": "https://www.google.com/maps/dir/?api=1&origin=Bryce+Canyon+UT&destination=Bryce+Canyon+UT&waypoints=Sunrise+Point|Mossy+Cave+Trail"
    }
  ]
}
```

### Staged weather alert (`seed/alert_thunderstorm.json`)

```json
{
  "source": "nws",
  "severity": "warning",
  "event": "Severe Thunderstorm Warning",
  "description": "NWS has issued a Severe Thunderstorm Warning for Bryce Canyon, UT. Damaging winds and large hail expected.",
  "startsAt": "2026-05-18T14:00:00-06:00",
  "endsAt": "2026-05-18T18:00:00-06:00",
  "affectedArea": "Bryce Canyon, UT",
  "tripId": "<paste trip page id>",
  "affectedDay": 2
}
```

---

## /spec/risks.md

STATUS: v2

| # | Risk | L | I | Mitigation |
|---|------|---|---|------------|
| 1 | Google Maps billing not enabled in time | M | H | Varun does this first thing; $300 trial credit on new accounts |
| 2 | Yelp Fusion trial cap (5000 calls total over 30 days) | L | H | 24h cache per ToS; pre-cache demo destinations in seed |
| 3 | Tavily key not provisioned | L | M | 2-min signup, no card |
| 4 | Notion button webhook payload shape unverified | M | H | Iman captures via webhook.site in S5; handler is defensive |
| 5 | Custom Agent doesn't pick right tool | M | M | Tool descriptions are instruction boundaries; pre-rehearsed phrasing; terminal fallback |
| 6 | Syncs-create-managed-DB confusion | M | H | AD-3 in architecture; copy-paste pattern in setup |
| 7 | Claude returns malformed JSON | L | H | Structured outputs are GA — constrained decoding guarantees schema |
| 8 | Notion file upload flakes | L | L | Stretch only; static Unsplash URL fallback |
| 9 | Itinerary takes >30s | M | H | Parallel external API calls; parallel Haiku 4.5 packing lists; pre-warm Sonnet schema |
| 10 | Reroute feels scripted not real | M | M | Reads from live syncs; show streaming log mid-reroute |

### Cut list (in priority order)
1. Notion cover image generation
2. scenicDetours dog-friendly filter
3. Reddit quote sourcing
4. Pet packing list
5. Live OpenWeather poll
6. Traffic Sync
7. Custom Agent / WOW #3 entirely

**Non-negotiable floor:** real trip brief → Plan Trip button → real Sonnet 4.6 call → ItineraryDays in Notion in <60s.

---

## /spec/talking-points.md

STATUS: v2

**"What are you building?"**
> Roam Agent is a Notion-native trip companion. Drop a trip brief into a Notion database — destinations, dates, who's coming including pets, dietary restrictions — and click Plan Trip. In 30 seconds you get a full day-by-day itinerary with packing lists for humans and pets, dietary-filtered restaurant picks, and live Google Maps directions. Then it watches the world. When a weather alert hits your route, the plan rewrites itself in Notion.

**"Who is it for?"**
> Travelers planning a long weekend who don't want to spend 4 hours in 12 tabs. Pet owners burning time hunting for dog-friendly stops. Anyone with a dietary restriction tired of "let me check the menu real quick."

**"What primitives does it use?"**
> All four, naturally. Workers — one TypeScript file deployed via ntn. Syncs — three managed databases the Worker owns: live weather, traffic ETAs, place hours. Agent Tools — five of them, bound to a Custom Agent called Roam Agent in the sidebar. Webhooks — the database button fires one inbound webhook, and a polled weather alert fires another.

**"What's novel vs ChatGPT, Wanderlog, or Google's AI trip planner?"**
> Three things. **One**, it's live. Wanderlog gives you a static itinerary. ChatGPT forgets the moment you close the tab. Roam Agent watches and rewrites. **Two**, pet and dietary tailoring is first-class — separate packing list per pet, restaurant filters that actually filter. **Three**, Notion is the durable workspace. The plan lives next to your packing list and your budget, and the Custom Agent is right there in the sidebar to answer follow-ups.

**"Why not just use Google's AI trip planner?"**
> Google plans the trip and hands it to you. It doesn't update. It doesn't know your dog. It doesn't filter by gluten-free. It doesn't live in your workspace next to your packing list. We do all four.

**"How does this scale?"**
> Notion's Workers runtime handles hosting. Yelp caches 24 hours per ToS. Tavily's free tier ships 1000 credits/month. Claude Sonnet 4.6 is $3/$15 per million tokens; a full plan is ~4k in, ~1k out — about 2.5¢ per plan.

**"What's the magic moment?"**
> The live reroute. Click Plan Trip and the plan appears. Drop in a thunderstorm warning, and Day 2's outdoor hike turns into the visitor center in the same Notion page, with the reasoning annotated, in 15 seconds. That's what no other trip planner does.

---

END OF SPEC v2.
