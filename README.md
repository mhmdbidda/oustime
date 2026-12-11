# Oustime

Smart Timetable and Exam Scheduler for universities. The product combines a deterministic scheduling engine with a bilingual workspace for academic data, constraints, publishing, sharing, accessibility, and optional AI assistance.

**Phases 1–8 are implemented.** Oustime provides foundation + i18n/RTL + Supabase RLS + authentication/onboarding; academic CRUD + CSV/Excel import + bilingual demo data; the pure `lib/scheduler` engine (Welsh–Powell, DSATUR, backtracking, room matching, simulated annealing, validation, explanations, incremental re-solve); Web Worker + server generation; schedule views; PDF/Excel/CSV/iCal exports; drag-and-drop editing + keyboard move + conflicts + undo/redo + locks + versions + public sharing + realtime; Conflict Graph; Explain Why; benchmarks; optional server-only NVIDIA NIM; Phase 8 polish, accessibility, performance, security, e2e, deployment, and a five-minute demo.

---

## Stack

| Layer           | Technology                                                      |
| --------------- | --------------------------------------------------------------- |
| Framework       | Next.js 15 (App Router), React 19, TypeScript strict            |
| Styling         | Tailwind CSS v3, shadcn/ui primitives, CSS variables            |
| Backend         | Supabase Postgres, Auth, Row Level Security, Storage, Realtime  |
| AI              | NVIDIA NIM (OpenAI-compatible HTTP), server-side only (Phase 7) |
| Localization    | next-intl, English and Arabic, logical CSS properties           |
| Forms           | react-hook-form, zod (shared client/server schemas)             |
| Data fetching   | TanStack Query, server components, server actions               |
| Client state    | Zustand                                                         |
| Charts / graphs | Recharts (benchmark), d3-force on canvas (conflict graph)       |
| Testing         | Vitest + Testing Library, Playwright                            |

---

## Quick start

```bash
npm install
cp .env.example .env.local   # Windows: copy .env.example .env.local
npm run dev
```

The app runs at [http://localhost:3000](http://localhost:3000) and redirects to `/en` or `/ar` based on the browser or the `NEXT_LOCALE` cookie.

The production build deliberately does **not** require Supabase credentials. Without them, `lib/env.ts` supplies safe placeholder values, `isSupabaseConfigured` is `false`, and every screen that needs data shows an explanatory setup notice instead of failing. Add real credentials to unlock authentication and the workspace.

### Environment variables

| Variable                        | Required                       | Purpose                                                                                                |
| ------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`      | Yes for live features          | Supabase project URL                                                                                   |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes for live features          | Public anon key, protected by RLS                                                                      |
| `SUPABASE_SERVICE_ROLE_KEY`     | Optional                       | Server-only operations that cannot use RLS                                                             |
| `NVIDIA_API_KEY`                | Optional (Phase 7 AI features) | Server-only NVIDIA NIM key. When missing, AI panels show setup notice; rest of app works unchanged     |
| `NVIDIA_MODEL`                  | Optional                       | Defaults to `nvidia/nemotron-3-ultra-550b-a55b`                                                        |
| `NVIDIA_BASE_URL`               | Optional                       | Defaults to `https://integrate.api.nvidia.com/v1`; use your self-hosted `/v1` base URL when applicable |
| `NEXT_PUBLIC_SITE_URL`          | Yes in production              | Base URL for OAuth redirects, shareable invite links, and canonical app links                          |
| `SUPABASE_URL`                  | Optional demo seeding          | Fallback Supabase URL for `scripts/seed-demo.mjs` when `NEXT_PUBLIC_SUPABASE_URL` is absent            |
| `SEED_ORG_ID`                   | Optional demo seeding          | Organization UUID passed to `npm run seed:demo`; `ORG_ID` is accepted as a fallback                    |
| `ORG_ID`                        | Optional demo seeding          | Alias/fallback organization UUID for local seed scripts                                                |
| `PLAYWRIGHT_BASE_URL`           | Optional e2e                   | Reuse an already-running app instead of starting `npm run dev`                                         |
| `PLAYWRIGHT_LIVE`               | Optional live e2e              | Set to `1` to enable real Supabase journeys; unconfigured public checks run without it                 |

Run `npm run check:env` to verify `.env.example` documents every application environment variable, includes production/demo/test keys, and contains no secret-looking placeholders. After `npm run build`, run `npm run check:client-secrets` to scan emitted `.next/static` output without printing secret values. Never put real secrets in `.env.example`; production secrets belong in Vercel/Supabase secret storage. `SUPABASE_SERVICE_ROLE_KEY`, `NVIDIA_API_KEY`, `SUPABASE_URL`, `SEED_ORG_ID`, `ORG_ID`, and `PLAYWRIGHT_*` are not browser configuration.

`SUPABASE_SERVICE_ROLE_KEY` and `NVIDIA_API_KEY` must never be imported by client components. The admin client lives in `lib/supabase/admin.ts` and is guarded by `server-only`.

---

## Supabase setup

1. Create a Supabase project.
2. Run the SQL files in `supabase/migrations/` **in filename order**:
   - `20261209000100_initial_schema.sql` — tables, enums, indexes, constraints, updated-at triggers, organization bootstrap.
   - `20261209000200_rpc_audit_rls.sql` — helper functions, audit logging, last-admin protection, `create_organization`, `accept_invitation`, and all RLS policies.
   - `20261209000300_storage.sql` — `avatars` and `organization-logos` buckets with owner/admin policies.
   - `20261209000400_data_management.sql` — audit triggers for academic data tables, the atomic `save_session(...)` RPC (session row plus group links), and the `seed_demo_data(organization_id, dataset)` RPC.
   - `20261209000500_phase4_generation.sql` — widens `schedule_entries.day` to exam offsets (0–366) and adds audit triggers for `schedules`/`scheduler_runs`.
   - `20261209000600_demo_exam_data.sql` — extends `seed_demo_data` with the demo `exam_config` upsert, adds the idempotent `seed_demo_exam_data(organization_id)` backfill RPC, and runs it once for workspaces the demo seeder already marked in `audit_log`.
   - `20261210000100_phase5_editing.sql` — schedule-editing RPCs (atomic entry replacement, version cloning, publishing/share token).
   - `20261210000200_phase7_ai_audit.sql` — the `log_ai_call(...)` security-definer RPC used to record AI calls in `audit_log` (counts/enums only).
   - `20261210000300_phase8_security.sql` — Phase 8 defense-in-depth organization-scoped references + AI audit metadata scrubbing. Before applying, run the included diagnostic checks; pre-existing cross-organization references must be repaired rather than silently rewritten.
   - `20261211000100_part_a_org_logo.sql` — **Part A branding (apply this to existing projects):** admits SVG in the `organization-logos` bucket, caps logo uploads at 2 MB, and returns `logo_url` from `get_public_schedule` so published pages render the organization's brand.
3. In **Authentication → URL Configuration**, set:
   - Site URL: your production URL.
   - Redirect URLs: `http://localhost:3000/auth/callback` and `https://<your-domain>/auth/callback`.
4. Enable the Email provider, and optionally Google if you want social sign-in.
5. Copy the project URL and anon key into `.env.local`, then restart the dev server.

The SQL can be run from the Supabase SQL editor or with the CLI:

```bash
supabase link --project-ref <ref>
supabase db push
```

### Invitations

Invitation emails are **not sent** in this phase. This is intentional: Supabase's built-in email limits and templates vary by project, so the app creates a secure, single-use token and shows the administrator a copyable link (`/{locale}/invite/{token}`). Share that link with the invitee through your own channel. The invitee signs in or creates an account with the invited email address, then accepts the invitation.

`NEXT_PUBLIC_SITE_URL` is used to build absolute invite links. Without it, the app falls back to `http://localhost:3000`; generated links are still relative-safe in development.

---

## Localization

- Locales: `en` (LTR) and `ar` (RTL), configured in `i18n/routing.ts`.
- Every route is prefixed: `/en/...` and `/ar/...` (`localePrefix: 'always'`).
- `/` is redirected by the next-intl middleware to the best matching locale.
- All user-facing copy lives in `messages/en.json` and `messages/ar.json`; the two catalogs must keep identical keys and ICU placeholders (enforced by a unit test).
- Layouts use logical CSS properties (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`) so Arabic mirrors correctly without conditional styles.
- Fonts: Plus Jakarta Sans for Latin, IBM Plex Sans Arabic for Arabic, and JetBrains Mono for codes/numbers, loaded through `next/font/google`.
- Part A white-label branding: the product has no fixed logo or name in the interface — its only identity is teal `#075056` and gold `#c0a017`. Pages with no organization (landing, auth) show a neutral calendar glyph; organization surfaces show `OrgBrand` (the organization's uploaded logo, or a teal initials tile with a gold accent) with the name in the user's language. Logos are optional at onboarding and in Settings → Organization (admins only; PNG/JPG/WebP/SVG, max 2 MB, validated on the server by metadata + byte sniffing) in the `organization-logos` bucket.
- Server actions validate a `locale` field, persist the preference, and set the `NEXT_LOCALE` cookie.
- The settings page exposes language and theme preferences; theme is managed by `next-themes` and stored both locally and on the profile.

---

## Architecture

```
app/
  [locale]/                 localized routes (landing, auth, app)
    (auth)/                 login, signup, forgot/reset password, onboarding, invite
    (app)/                  authenticated shell, dashboard, data management, settings
    [...rest]/              catches unknown localized paths → localized 404
  auth/callback/            Supabase PKCE / OAuth code exchange
components/
  app/                      app shell, workspace switcher, user menu
  auth/                     auth and onboarding forms
  settings/                 profile, organization, members, language, appearance
  data/                     resource table/forms, import wizard, demo-seed button
  ui/                       shadcn/ui primitives
lib/
  actions/                  server actions (auth, settings, data CRUD, import, demo seed) and shared error mapping
  data/                     entity definitions, zod schemas, form mappers, lookup options, import fields/normalization, persistence, revalidation
  auth/                     cached session context and invitation helpers
  supabase/                 browser, server, admin, middleware clients and queries
  scheduler/                pure scheduling engine: graph, greedy/DSATUR/backtracking, rooms, optimization, scoring, explanations (Phase 3)
  generation/               DB-row mapper, zod schemas, Web Worker + protocol, solver routing, persistence, exports (Phase 4)
  benchmark/                benchmark suite (rooms + dense slots-only), chart/CSV shaping, Web Worker + protocol (Phase 6)
  schedule/                 pure schedule helpers: focus filtering, grid building, exam dates (Phase 4); editor/history/diff (Phase 5); explain + graph-view models (Phase 6)
  ai/                       server-only NVIDIA NIM layer: client/config/audit, zod schemas, privacy filter, rate limiter, retrying JSON generation, parsers, advisor candidates, chat tools/loop, services (Phase 7)
  validations.ts            zod schemas with translation-key messages
  permissions.ts            role and last-admin rules shared by server and UI
  locale.ts                 locale resolution and path helpers
i18n/                       next-intl routing, request config, typed navigation
messages/                   English and Arabic catalogs
supabase/migrations/        schema, RPCs, RLS, storage
supabase/seed/             generated bilingual demo dataset (demo-dataset.json)
scripts/                   demo dataset generator and CLI seeder
types/                      generated-style database types and app view models
tests/unit/                 Vitest tests
tests/e2e/                  Playwright tests
```

### Rendering and data flow

- Public pages and auth screens are server components. Forms submit to server actions.
- The authenticated shell reads `getSessionContext()` (memoized per request with React `cache`) and redirects signed-out visitors to `/{locale}/login?next=...`, and users without an organization to `/{locale}/onboarding`.
- Dashboard and members data are fetched on the server through typed Supabase clients. Mutations revalidate affected paths and refresh the client route.
- Error codes from actions are stable keys; UI resolves them through `useErrorMessage()` and `Auth.errors`, falling back to a generic message for unknown codes.
- Every data screen has explicit loading (`loading.tsx` / skeletons), empty (`EmptyState`), error (retry + alert), and unconfigured states.

---

## Data management (Phase 2)

The `/data` workspace manages every academic entity through one metadata-driven UI (`lib/data/entities.ts`):

- **Overview** (`/{locale}/data`) — live record counts per section, an import entry point, and the demo-data loader.
- **Section pages** (`/{locale}/data/{entity}`) — searchable, filterable, paginated tables (20 per page) with create/edit dialogs and confirmed deletes. Search covers each entity's own columns plus related records (for example a room's building, a session's course or doctor); filters include building/type/active for rooms, department/active for doctors, type/level/lab for courses, course/doctor/kind/locked for sessions, and doctor/room plus weekday for unavailability blocks.
- **Import wizard** (`/{locale}/data/import`) — choose a data type, upload CSV/Excel (≤ 5 MB, ≤ 2,000 rows), map spreadsheet columns to fields (English and Arabic header aliases are auto-detected, and mapping stays editable), preview every row with per-row errors on the server, download an error-report CSV, then commit only the valid rows. Downloadable CSV/Excel templates with a sample row are generated from the same field definitions.
- **Demo data** — the overview can load a realistic bilingual dataset into an empty workspace: 6 buildings, 30 rooms, 40 doctors, 25 student groups, 60 courses, 142 sessions, 188 enrollments, and doctor/room unavailability blocks. The same dataset is available from the CLI:

```bash
npm run seed:generate                       # regenerate supabase/seed/demo-dataset.json
npm run seed:demo -- --org-id <uuid>        # load it (uses SUPABASE_SERVICE_ROLE_KEY from env/.env.local)
```

Server actions (`lib/actions/data.ts`, `lib/actions/import.ts`) re-check the caller's role (`canEditData`), validate with the shared zod schemas, verify that every foreign key belongs to the active organization, and write through `lib/data/persist.ts`. Sessions are saved atomically with the `save_session` RPC so a session and its group links never diverge. Viewers get read-only tables; admins and schedulers can create, edit, delete, import, and seed. Every mutation is recorded in `audit_log` by database triggers.

---

## Scheduling engine (Phase 3)

`lib/scheduler` is a pure TypeScript module (no UI, Supabase, or AI-provider imports; runnable in a Web Worker or on the server). Entry points:

- `solveSchedule(input, options)` — full pipeline (below).
- `resolveAffected(input, previousResult, changedSessionIds, options)` — incremental re-solve of only the affected conflict components.
- `validateSchedule(input, placements)` — hard/soft evaluation of a hand-made placement list (manual edits).
- `buildConflictGraph(input)` / `graphComponents(...)` — serializable conflict graph for the Phase 6 visualizer.
- `generateSyntheticInput(count, { seed, includeRooms })` — deterministic benchmark instances (also used by the Phase 6 benchmark page; `includeRooms: false` gives a slots-only instance).
- `explainSessionPlacement(input, placements, sessionId)` — recompute one session's explanation on demand (Phase 6 Explain Why; explanations are not stored).
- `assignRooms`, `repairUnroomedSessions`, `optimizeAssignments`, `evaluateAssignments`, `createRng`, `BinaryHeap`.

**Plain types, no DB mapping yet.** `lib/scheduler/types.ts` defines the engine's own input/output shapes (`SchedulerInput`/`ScheduleResult`). Phase 4 will map Supabase rows into these types and persist results into `schedule_entries`; the engine never sees database rows.

**Model.** Sessions are graph nodes; edges link sessions sharing a doctor, a student group, an individual student, or an explicit conflict (hash-map adjacency). Colors are period slots (`day` × `period`, flattened internally); a multi-period session occupies consecutive periods, so neighbor conflicts check occupied-range overlap, not just equal start slots. Slot domains are static start-slot sets (bitmask helpers in `graph.ts`) pre-filtered by fixed/locked pins, doctor unavailability, hard preferred-day/avoid-late rules, day overflow, and room-type existence.

**Algorithms.**

| Algorithm        | Method                                                                                                                                                                         | Notes                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `greedy`         | Welsh-Powell: descending degree (tie: input order), earliest feasible start                                                                                                    | Baseline; `nodesExplored` = placement attempts                                                                             |
| `dsatur`         | Max saturation (domain starts blocked by colored neighbors), tie-break degree, binary heap with lazy deletion                                                                  | `nodesExplored` = placement attempts                                                                                       |
| `backtracking`   | MRV + forward checking (neighbor domains pruned on overlap and hard custom constraints), values in slot order                                                                  | `timeoutMs`/`maxNodes` budgets; on abort or unsatisfiability returns the deepest partial assignment seen, flags in `stats` |
| `auto` (default) | Runs greedy + DSATUR, picks the better by (scheduled desc, colors asc, score asc); if sessions remain unscheduled and the instance has ≤ 300 sessions, also tries backtracking | `stats.requestedAlgorithm` records `'auto'`                                                                                |

All three honor the same hard rules: pinned sessions are seeded first (a pin conflicting with an earlier pin is unscheduled as `locked_conflict`), static domains, neighbor overlap, and hard custom constraints (`max_sessions_per_day`, `max_hours_per_day`, `max_consecutive_periods`, `preferred_days`, `avoid_late_slots`, `exam_max_per_day`, `exam_min_gap_slots`, doctor/room unavailability). Seeded runs are deterministic.

**Hard vs soft semantics (decisions).**

- Always hard: pairwise conflicts, doctor/room unavailability, fixed/locked slots, room type/capacity/availability. A session that cannot get a room (when rooms are supplied) is reported unscheduled (`no_suitable_room`) with its attempted slot, never placed room-less. With **no rooms supplied** the engine runs room-blind (pure graph coloring) and `roomId` is `null` without violations.
- `SchedulerDoctorInput.maxHoursPerDay`/`maxSessionsPerDay` are **soft targets** (doctor-overload penalties); encode a hard cap as an explicit constraint.
- `examConfig.maxExamsPerDay`/`minGapSlots` are **hard**; add soft `exam_*` constraints for stronger preferences.
- `kind: 'lab'` implies a lab room when `requiredRoomType` is omitted (lab-only rooms are hard).
- `locked: true` without `lockedSlot`/`fixedSlot` is unschedulable (`locked_without_placement`) and does not block others.
- `score` is the total soft penalty (lower is better; hard violations carry penalty 0 and should be empty for scheduled placements). `colorsUsed` counts distinct **occupied** period slots; `distinctStartSlots` counts distinct starts.
- Built-in soft penalties (configurable via `softWeights`): idle gaps inside doctor/group days, late periods (default threshold `periodsPerDay - 2`), doctor overload, building walking (haversine kilometres between consecutive same-day sessions, flat penalty without coordinates), and same-day multiple exams per group/student in exam mode.

**Rooms and optimization.** Slot coloring runs first, optional simulated annealing (`optimize: true`) improves slot-only soft score (pinned sessions never move; the best assignment seen is kept, so it never worsens), then rooms are matched by best-fit capacity (preserving lab rooms for lab sessions), with relocation repair and a slot-move repair for sessions whose slot is room-overcrowded. Walking penalties are scored on the final room assignment, so `stats.optimizations` scores are slot-only while `result.score` includes walking.

**Explanations (for Phase 6 "Explain Why").** Every placement carries `explanation`: `blockedSlots` (every non-chosen slot with static, neighbor, hard-constraint, and room reasons plus the blocking neighbors), `conflictingNeighbors` (all graph neighbors with conflict reasons and their slots), `constraintHits` (marginal soft penalties of the chosen slot; totals are de-duplicated in `violations`/`score`), `alternatives` (per-slot feasibility and estimated marginal penalty), and `room` (eligible/rejected rooms with codes). Unscheduled sessions carry the same data plus machine-readable reason codes. All explanation text is stable codes + params, never localized sentences — Phase 6/7 translate them.

**Incremental re-solve.** `resolveAffected` re-solves only conflict components containing changed (or newly added, or now-invalid) sessions; other components keep their exact previous slots/rooms, and their rooms stay reserved during re-matching. `stats.incremental` reports changed/re-solved/reused session ids.

**Benchmark snapshot (1000 sessions).** `tests/unit/scheduler-performance.test.ts` generates a deterministic 1000-session instance (seed 42; 5 days × 8 periods, optimization off) and solves it with each algorithm. Latest measured run (Vitest, this machine; runtimes include rooms, repair, scoring, and explanations and will vary by hardware — scheduled/colors/score are deterministic for the seed):

| Algorithm    | Runtime  | Colors used | Score    | Scheduled |
| ------------ | -------- | ----------- | -------- | --------- |
| Greedy       | 748.3 ms | 36          | 8889.242 | 1000/1000 |
| DSATUR       | 763.4 ms | 36          | 9195.369 | 1000/1000 |
| Backtracking | 666.1 ms | 36          | 8909.201 | 1000/1000 |

Every session now schedules: the Phase 6 generator produces enough lab rooms with cohort-sized capacities (see decision 32), so room scarcity no longer strands labs. The test asserts ≥ 900 scheduled, `colorsUsed` within the grid, finite scores, < 30 s per algorithm, and zero hard violations for the greedy result.

---

## Generation, schedule views, and exports (Phase 4)

`/{locale}/generate` runs the engine on the workspace data. The page first previews the mapped input for the chosen mode (session count, warnings, solver route), then either:

- runs the engine in a **Web Worker** (`lib/generation/scheduler.worker.ts`) with stage messages, an elapsed-time progress bar, and cancel via `worker.terminate()` — inputs up to **500 sessions**; or
- falls back to **`POST /api/generate`** for larger inputs (or when Workers are unavailable, or on request after a worker failure): the server maps the rows itself, solves, persists, and returns a lean summary.

Either way results are persisted by `lib/generation/persist.ts` into a new `schedules` row (versioned by name+mode, linked to its parent), one `schedule_entries` row per scheduled session at its start slot (multi-period durations come from the session row), and a `scheduler_runs` row whose `stats` JSON carries the run statistics plus every unscheduled session with its engine reason codes and violations (explanations are not stored — they are large and recomputed by Phase 6 tooling instead). Worker-submitted results are re-validated on the server with the engine's `validateSchedule` (hard violations or unknown session/room ids are rejected) before saving; a failed save keeps the generated result in the page for retry. Entry inserts chunk at 500 rows with rollback-by-delete on failure, and audit triggers (migration `0005`) record schedule/run writes.

**Mapper (`lib/generation/mapper.ts`).** Pure row→`SchedulerInput` mapping, unit-tested: timetable mode excludes `exam` sessions and exam mode includes only them; student ids come from course enrollments (direct plus group-enrolled members, falling back to session-group members when a course has no enrollments); `requires_lab` courses imply lab rooms; inactive doctors are dropped from engine doctor inputs while their sessions keep the doctor id for conflicts. Exam days are offsets from `exam_config.start_date`; `fixed_day` is an offset in exam mode; `specific_date` unavailability converts to an offset and weekday-only blocks expand to matching offsets; `min_gap_minutes` converts to empty slots as `ceil(min_gap / period_length)`. `constraints` rows (and `doctor_preferences` as soft doctor-scoped rules) convert by `constraint_type` with camelCase/snake_case params; unknown or malformed rows are skipped with warnings shown in the generator instead of failing the run. Source fetching pages past Supabase's 1000-row limit per table.

**Schedule views (`/{locale}/schedules`, `/{locale}/schedules/{id}`).** The detail page reads the saved entries plus the latest run, and renders — server-side, from `?view=&focus=` query params — a weekly grid per **group**, **doctor**, **room**, or **building** (multi-period sessions merge cells for single-entity views; building cells list concurrent rooms), colored by session kind with a legend. Exam schedules additionally offer an **exam calendar** grouped by date, and every view becomes a date grid in exam mode. Unscheduled sessions are listed with translated engine reasons, and the latest run summary (score, algorithm, seed, runtime, counts) is shown. Everything is bilingual (Arabic names/locales/RTL via logical properties) and print-friendly: app chrome and toolbars hide in print and grids keep their colors (`print-color-adjust`).

**Exports** act on the currently displayed view/focus and include an Unscheduled section/sheet where relevant:

- **PDF** — landscape A4 generated with jsPDF, but the table is first drawn to canvas with the page's Cairo font and embedded as page images. jsPDF's own text output cannot shape Arabic (no shaping/bidi), so canvas rendering is what makes Arabic glyphs correct; the trade-off is rasterized (non-selectable) PDF text.
- **Excel** — SheetJS workbook (`Schedule` sheet, plus `Unscheduled` when non-empty).
- **CSV** — UTF-8 BOM-prefixed so Excel opens Arabic correctly.
- **iCal** — RFC 5545 events with escaped text and 75-octet folding; timetable entries anchor to the next occurrence of their weekday, exam entries to `exam_start + offset`, times from `day_start_time` and the period length.
- **Print** — browser print of the exact view shown.

---

## Conflict graph, Explain Why, and benchmark (Phase 6)

**Conflict graph visualizer (`/{locale}/schedules/{id}/graph`, linked from the schedule view and the editor).** The page loads the saved schedule's engine input and entries on the server (`lib/supabase/queries/graph.ts`), builds a serializable node/edge model (`lib/schedule/graph-view.ts`: every session with its slot, doctor, groups, room, degree, and neighbors, plus every conflict edge with its reasons), and renders it in a client canvas (`components/schedule/conflict-graph-visualizer.tsx`) driven by a d3-force simulation (link + many-body + center + collide). Canvas rendering with device-pixel-ratio scaling, edge thinning past ~2,500 visible edges, and a stoppable simulation keep 200–1000 node graphs smooth. Nodes are colored deterministically by time slot (a fixed palette; unscheduled sessions are grey), with a slot legend. Filters narrow the graph by student group, doctor, and day (including an "unscheduled only" day sentinel, `-1`). Wheel zoom, drag pan, node dragging, zoom/reset buttons, and keyboard pan/zoom (arrows, `+`/`-`/`0`) are supported. Clicking a node highlights it and its neighbors (everything else dims), lists the neighbors with their conflict reasons and slots (clickable to move the selection), and recomputes that session's explanation on demand in the side panel.

**Explain Why (from schedule views, the exam calendar, unscheduled lists, and the editor).** Explanations are not stored with a schedule, so they are recomputed when the panel opens. The engine gained `explainSessionPlacement(input, placements, sessionId)` (`lib/scheduler/explain.ts`), which rebuilds the solver context from the current placements and returns the same `ExplanationBuilder` data the solver produces inline (blocked slots with neighbor/static/hard/room reasons, conflicting neighbors, marginal constraint hits, per-slot alternatives with estimated cost, and room eligibility/rejections), or an unscheduled explanation with `chosenSlot: null`. Saved-schedule views call the viewer-safe server action `explainSessionAction` (`lib/actions/explain.ts`, zod-validated ids, any organization member) which loads the mapped input with entry locks applied exactly as the editor applies them; the editor instead recomputes locally against its live entries via `buildExplainPanelData` (`lib/schedule/explain.ts`), so explanations track unsaved drags. The shared panel (`components/schedule/explain-panel.tsx` + `explanation-sections.tsx`) shows the chosen slot, a blocked/feasible/hits summary, neighbors, every blocked slot with its blockers, constraint hits with hard/soft nature and penalty, feasible alternatives ranked by estimated cost, and room eligibility (assigned room, eligible rooms, rejected rooms with codes and occupants) — all through next-intl (`Explain` namespace) with loading skeletons and an error/retry state.

**Benchmark (`/{locale}/benchmark`).** `lib/benchmark/benchmark.ts` runs the engine's synthetic generator and all three concrete algorithms over 50, 200, and 1000 sessions in two modes: **with rooms** (normal generator output) and **slots-only** (no rooms/buildings/room unavailability on a denser graph: `max(4, n/16)` groups and doctors instead of the normal `n/12`, and 6 periods/day, via `generateSyntheticInput(..., { includeRooms: false, groupCount, doctorCount, periodsPerDay: 6 })`). The suite runs in a Web Worker (`lib/benchmark/benchmark.worker.ts`) with per-run progress messages that stream finished rows into the page and a cancel button that terminates the worker. Each run is budgeted at 15 s / 60,000 search nodes (`BENCHMARK_TIMEOUT_MS`/`BENCHMARK_MAX_NODES`); the page shows a determinate progress bar with the current dataset/algorithm, Recharts bar charts for runtime, colors used, soft score, and backtracks (grouped by dataset, one series per algorithm), a full results table (scheduled/total, colors, score, runtime, nodes, backtracks, timeout/node-limit flags), and CSV export (BOM-prefixed for Excel). On seed 42 the dense slots-only datasets separate clearly — e.g. at 1000 sessions greedy schedules 914 and DSATUR 942 (both 30 colors), while backtracking exhausts its 60k-node budget (~60k backtracks) and returns its deepest partial assignment; with rooms, all three schedule 1000/1000.

---

## NVIDIA NIM AI assistance (Phase 7)

AI assists; the deterministic scheduling engine decides. All AI code lives in `lib/ai` and runs **server-side only**. The only AI provider is **NVIDIA NIM**, using its OpenAI-compatible Chat Completions endpoint.

### Required / optional server configuration

```env
NVIDIA_API_KEY=nvapi-...
NVIDIA_MODEL=nvidia/nemotron-3-ultra-550b-a55b
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
```

- Model: **`nvidia/nemotron-3-ultra-550b-a55b`**, NVIDIA Nemotron 3 Ultra (550B total / 55B active).
- `NVIDIA_MODEL` is optional and defaults to that model.
- `NVIDIA_BASE_URL` is optional; self-hosted NIM can point at its `/v1` base URL.
- `NVIDIA_API_KEY` is read only in `lib/ai/config.ts`, passed only to `lib/ai/client-nvidia.ts`, and never reaches client components or bundles.
- Key-less local NIM currently still needs a non-empty `NVIDIA_API_KEY` unless that check is explicitly relaxed.
- Restart after changing model or endpoint. Confirm your NVIDIA account has access to this model.
- Without `NVIDIA_API_KEY`, every AI surface shows a translated setup notice and its AI action is disabled; scheduling, deterministic advisor candidates, and all non-AI features keep working. Advisor output can remain engine-ranked without AI explanations.

### Structured output + tool calling

NVIDIA lists **function calling** for Nemotron 3 Ultra, but its model card does not list native structured output. We do not send unsupported response-format fields. Instead, prompts require one JSON object; `extractJsonObject` extracts it, **zod schemas** validate every response, and `generateJsonWithRetry` retries invalid JSON/schema output and transient failures with backoff. No invalid model output can be saved or applied.

All Phase 7 schemas remain validated, including NL constraints, explanations, advisor ranking, chat proposals, and import cleanup. Final placements additionally require engine checks.

For tool calls, the assistant uses NVIDIA NIM tools over four read-only aggregate tools. Nemotron 3 Ultra tool requests send:

```json
"chat_template_kwargs": { "enable_thinking": true, "force_nonempty_content": true }
```

Provider-returned assistant content is echoed back verbatim for tool round trips, including provider-specific reasoning fields; tool results use matching call ids. The bounded loop can call `get_doctor_load`, `get_room_usage`, `get_conflicts`, and `get_unscheduled_sessions`. Final answers are extracted into `{ message, proposals }`.

### Safety, privacy, audit, retry/timeout

Server actions in `lib/actions/ai.ts` are the primary entry points; thin route handlers under `app/api/ai/{constraints,explain,advisor,chat,import-cleanup,apply}` share auth, zod, per-user rate limiting, audit, validation, and error mapping. Stable errors include `aiNotConfigured`, `aiRateLimited`, `aiUnavailable`, `aiInvalidResponse`, and `aiTimeout`. Provider HTTP `429`, timeout, transient `5xx`, invalid responses, and schema errors follow bounded retry/backoff where applicable. Each call has a 60-second abort timeout. Per-user rate limiting is 20 calls/minute/user/feature (in-memory per process).

Privacy filtering (`lib/ai/privacy.ts`): no student names, numbers, emails, phones, keys, or other personal data are sent; only opaque ids, group links, anonymized aggregates, and permitted staff/course/room labels are included. Sensitive import fields are masked **and** suggestions for them are dropped. Doctor/staff names may be sent where required. Audit entries contain counts, enums, model, feature, status, and latency only.

### Phase 7 features

- **Natural-language constraints** (Arabic/English): structured proposals resolved against workspace ids/names/codes and re-validated with `constraintFormSchema`; preview first; **nothing saved until confirm**; saved through `saveConstraintAction`.
- **Explain Why narrative**: engine explanation compacted to labeled facts; short bilingual narration; **Explain with AI**.
- **Conflict-resolution advisor**: engine-computed change-slot, change-room, and swap candidates, filtered so no new hard violations; AI only ranks/explains; deterministic fallback. **Apply** re-runs `applyPlacementChanges` + engine validation + `replace_schedule_entries`.
- **Scheduling assistant** (`/{locale}/assistant`): read-only facts, concrete proposals, explicit approval; editors only; `validateSchedule`; atomic persistence.
- **Import cleanup**: first 200 mapped rows, sanitized; per-row/field suggestions for messy names, duplicates, ar/en mismatches; Accept/Reject individually or all; normal preview/commit flow.

---

## Roles and permissions

| Capability                    | Admin         | Scheduler                  | Viewer         |
| ----------------------------- | ------------- | -------------------------- | -------------- |
| View workspace data           | Yes           | Yes                        | Yes            |
| Create/edit academic data     | Yes           | Yes                        | No             |
| Edit organization settings    | Yes           | No                         | No             |
| Invite members                | Yes, any role | Yes, scheduler/viewer only | No             |
| Change roles / remove members | Yes           | No                         | No             |
| Publish/share schedules       | Yes           | Yes                        | No (read-only) |

Rules enforced in both `lib/permissions.ts` and the database:

- A scheduler can never invite an administrator (prevents privilege escalation).
- Only administrators can update or revoke invitations or manage memberships.
- The last administrator cannot be demoted or removed; this is protected by `protect_last_admin()` in Postgres as well as UI/server checks.
- Users cannot remove themselves through the members screen.

`profiles` has no email column. Teammates can see each other's names and avatars, but email addresses stay in `auth.users` and are not exposed to other members.

---

## Database overview

Core tables: `organizations`, `profiles`, `memberships`, `invitations`, `buildings`, `rooms`, `room_unavailability`, `doctors`, `doctor_unavailability`, `doctor_preferences`, `student_groups`, `students`, `courses`, `enrollments`, `sessions`, `session_groups`, `time_config`, `exam_config`, `constraints`, `schedules`, `schedule_entries`, `scheduler_runs`, `audit_log`.

The complete schema for the product is present now so later phases only add engine logic and UI. Phase 1 seeds nothing: an organization is created through `create_organization(name, name_ar, slug, locale)`, which also creates the owner membership, default time config (6 periods, 50-minute periods, 08:00 start), default exam config (later date-filled), and an audit entry.

Security highlights:

- RLS is enabled on every application table.
- Helper functions `is_org_member`, `has_org_role`, and `shares_organization_with` use `security definer` with a fixed `search_path`.
- `accept_invitation(token)` validates status, expiry, and email match, marks the invite accepted, creates the membership, and sets the active organization atomically.
- Membership and invitation changes are appended to `audit_log`.
- Storage buckets: public read, owner-only avatar writes, admin-only organization logo writes.

Default organization timezone is `Asia/Riyadh`; change it in the organization row or (in a later phase) the time settings screen.

---

## Authentication flows

- **Email + password** signup/login with zod validation and translated field errors.
- **Email confirmation** redirects through `/auth/callback`, which exchanges the code server-side and only allows safe local `next` paths.
- **Password reset** uses the Supabase recovery link and the callback; invalid or expired sessions render a translated retry state.
- **Google OAuth** is wired through a server action and the same callback.
- **Onboarding** creates the first organization and membership, then redirects to the dashboard.
- **Invitations** are accepted after login; the invite page handles invalid, expired, revoked, already-used, wrong-email, and already-member cases.

Signed-out visitors to `(app)` routes are redirected to login with a `next` parameter. Users without an active organization are redirected to onboarding.

---

## Scripts

```bash
npm run dev          # development server
npm run lint         # ESLint, zero warnings allowed
npm run typecheck    # tsc --noEmit
npm test             # Vitest unit and integration tests
npm run test:watch   # Vitest watch mode
npm run test:e2e     # Playwright (installs no browsers automatically)
npm run build        # production build
npm run seed:demo    # load demo dataset into an organization (-- --org-id <uuid>; add --exam-only to backfill exam demo data)
npm run seed:generate # regenerate the demo dataset JSON
npm run format       # Prettier
```

First-time Playwright setup:

```bash
npx playwright install chromium
```

Unit tests cover catalog parity and ICU placeholders, error-code coverage, role and last-admin rules, every zod schema (including the Phase 2 entity schemas and form mapping), import header mapping, Arabic/English scalar parsing, row normalization with reference resolution and duplicate detection, entity-definition translation coverage, demo-dataset integrity (volumes, bilingual names, referential integrity), locale helpers, validation message mapping, action error mapping, UI utilities, the Phase 3 scheduling engine (graph builder, heap/RNG, all three algorithms, fixed/locked sessions, durations, rooms, hard exam/custom constraints, soft scoring, explanations, auto selection, optimization, incremental re-solve, determinism, and a 1000-session performance benchmark), Phase 4 (DB-row mapper including exam offsets and constraint conversion with warnings, result→entry/run-stats round-trips, solver routing threshold, CSV/Excel/iCal/PDF-model builders, and schedule-view filtering/grid/focus helpers), Phase 5 editor/history/diff helpers, and Phase 6 (on-demand explanation recomputation and panel shaping, conflict-graph view filtering/colors/options, benchmark inputs including lab-room sufficiency and dense slots-only separation, suite progress, chart grouping, CSV export, and the benchmark worker protocol), Phase 7 (AI privacy filter redaction/violation detection, rate-limiter windows and bucket isolation, structured-output schemas, retry/backoff/JSON extraction with a mocked NVIDIA client, NL target resolution against the editor schema, compact-explanation privacy, advisor slot/swap candidate generation and engine validation, chat tool aggregates, and the mocked function-calling chat loop). Playwright covers locale routing, English/Arabic landing pages, LTR/RTL attributes, auth screens, localized 404, and the unconfigured dashboard/settings states. E2E runs serially because the Next dev server compiles routes on demand and shares the `.next` cache.

---

## Decisions and scope notes

1. **Tailwind v3, not v4.** Chosen for stable shadcn/ui compatibility and predictable CSS-variable theming.
2. **Always-prefixed locales.** `/en` and `/ar` are explicit, which keeps middleware, redirects, invite links, and SEO unambiguous. `/` redirects to a detected locale.
3. **Build without credentials.** Missing Supabase env vars must not break CI or a fresh clone. Placeholder URLs and `isSupabaseConfigured` allow public pages and documentation to render while data features show setup notices.
4. **Full schema in Phase 1.** All tables from the specification exist now; later phases add scheduling logic, seed/demo content, imports, exports, and AI assistance.
5. **Invitation links instead of email delivery.** Documented above; this avoids depending on project-specific SMTP configuration in Phase 1.
6. **Server-side error codes, client-side translation.** Actions never return English sentences; they return keys that are translated by the active locale. This keeps Arabic and English behavior identical.
7. **zod messages are translation keys.** `lib/validation-messages.ts` maps schema messages to `Validation.*` entries; raw validator text never reaches the UI.
8. **Last-admin protection in the database.** UI and server checks improve the experience, but `protect_last_admin()` is the authoritative guard against race conditions.
9. **`profiles.active_organization_id`** is the source of truth for the active workspace; the shell switcher updates it and refreshes server data.
10. **Cairo + Inter** are loaded with `next/font` rather than remote CSS imports, avoiding layout shift and external runtime requests.
11. **`app/[locale]/[...rest]`** exists so unknown localized URLs render the translated 404 instead of Next's default global page (there is no root `app/layout.tsx`; the locale layout owns `<html>` and `<body>`).
12. **Phase 1 scope.** Phase 1 deliberately excluded the scheduling engine UI, academic data CRUD, constraints management, schedule generation, publishing/export, AI features, and demo seed data; Phase 2 delivered the data items, and the rest remains for later phases.
13. **Phase 2 data layer decisions.** One metadata-driven resource UI (`lib/data/entities.ts`) renders all ten sections so search, filters, pagination, and forms behave identically; dialogs submit `FormData` to server actions validated by the shared zod schemas (no duplicated client schemas). Reference ownership is re-validated on the server beyond RLS, sessions save through the atomic `save_session` RPC, and academic tables write to `audit_log` via triggers. Import parsing (SheetJS) and column mapping run in the browser, but normalization and all writes happen on the server; templates and error reports are generated client-side from the same import definitions.
14. **Demo dataset.** `supabase/seed/demo-dataset.json` is generated by `scripts/generate-demo-dataset.mjs` (40 doctors, 60 courses, 25 groups, 30 rooms, 202 sessions including one exam per course, 188 enrollments, bilingual names throughout, plus a demo `exam_config`: 2026-12-13 to 2026-12-31, 3 slots per day, 60-minute minimum gap, max 2 exams per student per day) and loaded atomically through the `seed_demo_data` RPC, which refuses to run when academic data already exists and upserts the demo exam period (every organization already has a default `exam_config` row). The in-app button and `npm run seed:demo` share the same dataset and RPC.
15. **Phase 3 engine types are DB-free.** `lib/scheduler/types.ts` holds plain engine input/output types only; mapping Supabase rows in/out is Phase 4 work, so the engine stays worker/server portable and unit-testable without a database.
16. **Phase 3 hard/soft semantics.** Doctor daily maxima on the doctor input are soft overload targets (hard caps are explicit constraints); `examConfig` limits are hard; empty room lists mean room-blind coloring; `kind: 'lab'` implies a lab room. `colorsUsed` counts occupied period slots and `score` sums soft penalties only. These choices are documented with the constraint types in `lib/scheduler/types.ts`.
17. **Phase 3 pipeline order.** Coloring → optional simulated-annealing slot optimization → best-fit rooms (lab-preserving) → room relocation repair → slot-move repair for room-starved sessions → final scoring (including building walking) and explanations. Backtracking returns its deepest partial assignment under timeout/node-limit instead of failing, and `auto` prefers DSATUR on exact ties.
18. **Phase 3 explanations are machine-readable.** Placements carry blocked slots, conflicting neighbors, marginal constraint hits, per-slot alternatives, and room eligibility as stable codes/params; Phase 6 renders them and Phase 7 narrates them through NVIDIA NIM. Marginal hit penalties are explanatory — authoritative totals live in `violations`/`score`, de-duplicated.
19. **Phase 4 solver routing.** Inputs up to 500 sessions run in a Web Worker (`SERVER_SOLVE_SESSION_THRESHOLD` in `lib/generation/run-solve.ts`); larger inputs — or environments without Workers — use `POST /api/generate`. The engine is synchronous, so worker progress brackets the solve (preparing/solving stages plus an elapsed-time estimate capped at 92%) and cancel terminates the worker; the server route reports a solving/saving stage with the same elapsed estimate.
20. **Phase 4 persistence shape.** One `schedule_entries` row per scheduled session at its start slot (the unique key allows no more); durations are recovered from `sessions` at view time. Unscheduled sessions and violations live in `scheduler_runs.stats` JSON (reason codes persisted, explanations not), which is also what the schedule detail page reads back for its unscheduled list and run summary. Worker results are re-validated server-side with `validateSchedule` before saving.
21. **Phase 4 exam mapping.** Exam days are offsets from `exam_config.start_date`; a session `fixed_day` is read as an offset in exam mode; date-specific unavailability converts to offsets and weekday-only blocks expand to every matching offset; `min_gap_minutes` becomes empty slots via `ceil(gap / period_length_minutes)`. Timetable mode ignores date-only unavailability with a warning. Migration `0005` widens `schedule_entries.day` from 0–6 to 0–366 so exam offsets fit.
22. **Phase 4 constraint rows.** `constraints.constraint_type` values map directly to engine constraint kinds (hyphens normalized); `doctor_preferences` become soft doctor-scoped constraints. Params accept camelCase or snake_case keys. Unknown types, soft `doctor_unavailable`/`room_unavailable`, invalid params, and references to unknown records are skipped with warnings (shown in the generator) rather than failing the run. Phase 5 adds the constraints editor; see decision 25 below.
23. **Phase 4 PDF export.** PDFs are rasterized canvas pages embedded in jsPDF output using the loaded Cairo font, because jsPDF text cannot shape Arabic. CSV carries a UTF-8 BOM, Excel uses SheetJS (already a dependency), and iCal uses floating local times anchored as documented above.
24. **Demo exam backfill.** Exam sessions written into the demo dataset run 2 periods for 3-hour courses and 3 for 4-hour courses, sit in halls, are never fixed (exam days are offsets from `exam_config.start_date`), and reuse each course's lecture doctor, enrolled groups, and cohort size — a rule that depends only on stored course fields, so the `seed_demo_exam_data` RPC can reproduce exactly those exams for workspaces that loaded the pre-exam demo data, without clearing anything else. The RPC upserts the same demo exam period and skips courses that already have an exam, so the "Load exam demo data" button (and `npm run seed:demo -- --exam-only`) is safe to run more than once; migration `0006` also runs it once for organizations marked `demo.seeded` in `audit_log`.
25. **Phase 5 constraints editor.** `constraints.constraint_type`/`scope` stay free text in the database (the Phase 4 mapper already tolerates them), so the editor offers the supported engine types and scopes while showing stored rows with unknown types as read-only warnings instead of discarding them. `room_type_required` is deliberately _not_ mapped to an engine constraint: the mapper resolves the most specific rule (session → course → kind → organization) into each session's `requiredRoomType`, and the engine's existing room-type checks enforce it. Soft/hard nature, weight, scope target, availability windows, day sets, and numeric params are validated with zod on the server, and every write is role-gated by RLS plus an action check.
26. **Phase 5 entry locks.** A schedule pin is stored as `schedule_entries.locked` rather than mutating the academic session. The editor overlays entry locks onto the engine input (`applyEntryLocks`), so re-optimisation pins locked entries (including their room) and leaves unlocked academic `fixedSlot` sessions movable. Unlocking an entry clears the engine pin immediately, and the client re-applies locks from its local entries so a just-unlocked session can be dragged before the next server refresh.
27. **Phase 5 versions are immutable clones.** Saving a version snapshots the current schedule into a new draft (`parent_id` points at the source, version number = next for the same organization/mode/name) and copies entries plus the latest scheduler run. Restoring an old version uses the same clone RPC, so history is never rewritten; publishing/unpublishing only changes that version's `status`/`published_at`/`share_token`.
28. **Phase 5 public sharing uses an RPC.** The share page calls `get_public_schedule(token)`, a `SECURITY DEFINER` function available to `anon`, instead of opening anonymous RLS policies on schedules/entries. It returns only published schedules, resolves course/doctor/room/building/group labels server-side, and is deliberately token-scoped; rotating or unpublishing revokes access immediately.
29. **Phase 5 drop validation.** Drops are checked in the browser for instant red/green feedback and re-checked on the server with the same `validateDrop` helper. Only _new_ hard violations involving the dragged session block a drop, so pre-existing workspace conflicts do not freeze the editor; undo/redo and re-optimisation persist through the atomic `replace_schedule_entries` RPC. Supabase Realtime (`schedule_entries`, `schedules`) refreshes open editors after collaborator changes, with the server response remaining authoritative.
30. **Phase 6 explanations are recomputed, never stored.** `explainSessionPlacement` in the pure engine rebuilds the solver context from a scheduler input plus placements and reuses `ExplanationBuilder`, so a saved schedule's Explanation Why panel is computed on open rather than read from storage (explanations are large and would go stale after manual edits). Schedule views fetch through a viewer-safe server action; the editor computes locally against its live entries (entry locks applied the same way as re-optimisation). Label maps (sessions, rooms, doctors, groups) travel with the payload so neighbor/room references render as localized names.
31. **Phase 6 graph rendering.** The conflict visualizer renders to canvas (not SVG/DOM nodes) with a d3-force simulation, deterministic slot colors, and dimming of non-neighbors on selection; interaction is hit-tested in graph coordinates. The day filter's `-1` value is the unscheduled-only sentinel documented in `lib/schedule/graph-view.ts`.
32. **Phase 6 generator and benchmark shapes.** `generateSyntheticInput` now creates `clamp(n/12, 12, 90)` rooms with a guaranteed 40% lab share (chosen by seeded index sampling) and capacities that fit the generated cohorts (labs 40–100, halls/seminars 40–130), so the normal mode schedules essentially every session (1000/1000 at seed 42) and room scarcity no longer masks slot-algorithm differences; `includeRooms: false` returns a slots-only instance. The benchmark's slots-only mode additionally compresses groups/doctors to `max(4, n/16)` and shortens the day to 6 periods, and bounds every run at 15 s / 60,000 nodes so dense backtracking terminates with a flagged partial result instead of hanging the worker.
33. **Phase 7 transport.** AI features are implemented once as server actions (`lib/actions/ai.ts`) over services in `lib/ai/services.ts`, with thin `/api/ai/*` route handlers delegating to the same actions so HTTP status/Error-code mapping and the UI share one auth, zod, rate-limit, and audit path. The `AiClient` interface (`lib/ai/types.ts`) isolates NVIDIA NIM; unit tests mock it, and `lib/ai/client-nvidia.ts` implements the server-only HTTP adapter.
34. **Phase 7 privacy boundaries.** Staff (doctor) names are sent where a feature must refer to a person; student personal data never is. The NL catalog selects students as id + group only, explanations replace shared-student ids with counts, chat tools expose aggregates, and import cleanup masks sensitive fields _and_ drops suggestions for them (so no accepted suggestion can clobber a real student name/number). Emails/phones are redacted everywhere, including for doctors.
35. **Phase 7 advisor determinism.** Fix candidates are generated and validated by the engine (`validateSchedule`, no-new-hard-violations rule shared with the editor); AI only ranks candidates and writes reasons, with the deterministic (hard-delta, score-delta) order as fallback when AI is unconfigured/fails. Applying any suggestion — advisor or chat — re-validates on the server and persists atomically via `replace_schedule_entries`.
36. **Phase 7 audit + rate limits.** `audit_log` has no authenticated-insert policy, so AI calls are logged through the `log_ai_call` security-definer RPC (migration `20261210000200_phase7_ai_audit.sql`), which whitelists feature/status and stores count metadata only. Rate limiting is an in-memory per-process sliding window (20/min/user/feature); on multi-instance serverless deployments each instance enforces it independently, which bounds per-session abuse without extra infrastructure.
37. **Phase 7 chat shape.** The assistant runs a bounded tool loop (max 4 rounds) over read-only aggregate tools, then a second structured-extraction call produces `{message, proposals}`; if extraction fails, the conversational answer is returned with no proposals. Proposals are validated with the engine in the action layer, shown with valid/conflict badges, and applied only by editors after explicit approval.

---

## Security notes

- RLS is the primary authorization boundary; server actions repeat role checks for clear errors but never bypass RLS with the service-role key for user operations.
- The service-role client is server-only and currently used only where an operation cannot be expressed through RLS (for example resolving an invitation by token).
- All redirect targets pass through `safeRedirectPath` to block open redirects and control characters.
- Input is validated with zod on the server; UUIDs and invite tokens are format-checked before queries.
- Student personal data must never be sent to NVIDIA. Phase 7 enforces this with the `lib/ai/privacy.ts` sanitizer (redaction + anonymized aggregates), catalog queries that never select student names/numbers, audit logging through the `log_ai_call` RPC (counts only, no keys or personal data), per-user rate limits, and server-only access to `NVIDIA_API_KEY`.
- HTML is rendered through React escaping; no user-provided HTML is injected.

---

## Phase 8 — polish, accessibility, performance, security, verification

### Consistent UI and route states

- Shared `ConfirmDialog`, `EmptyState`, `Skeleton`, shared `(app)` / `(auth)` / locale error + loading boundaries, per-route schedule/data loading where present, explicit empty/unconfigured/not-found/error/retry states, translated toasts, and localized confirmation for destructive/publishing actions.
- Product name **Oustime**; English + Arabic; LTR + RTL; light + dark; logical CSS; responsive verification at **390×844 mobile**, **768×1024 tablet**, **1440×900 desktop**.
- **Schedule editor keyboard alternative:** keyboard-move form for scheduled + unscheduled sessions; session/day/period/room selection; hard-conflict feedback; cancel; M shortcut on a focused session; `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl+Y`; keyboard-safe form-control checks; `Escape`; ARIA live regions; test hooks `keyboard-session`, `keyboard-day`, `keyboard-period`, `keyboard-room`, `schedule-slot-*`, `scheduled-session-*`, `unscheduled-session-*`.
- Existing keyboard-accessible schedule tables, native buttons/forms, shared Radix dialogs, skip link, focus rings, translated labels, print output; Conflict Graph keyboard pan/zoom + neighbor list + `prefers-reduced-motion`; reduced-motion CSS + JS; contrast-token adjustments.
- Global error uses next-intl rather than hardcoded copy; close buttons and shared symbols localized; no raw injected HTML.

### Performance

- Conflict Graph `next/dynamic`, `ssr:false`, skeleton; loaded only on that route and when nodes exist in the rendered component.
- Benchmark panel `next/dynamic`; chart-heavy route split; verify Recharts chunks are not in shared initial JS. The page also has skeleton + empty + error + retry.
- PDF `jspdf` remains `import()`-ed inside PDF export; PDF rendering is separate from initial schedule rendering; verify `jspdf` is not fetched before clicking PDF. Arabic canvas + Cairo shaping remains; PDF pages are emitted per table page. Verify chunking for very large 1000-session PDFs in profiling.
- `xlsx` removed from eager schedule-export import; `buildExcelBuffer` uses `await import('xlsx')` only on Excel; schedule CSV/iCal/PDF-model helpers remain lightweight; `xlsx` dynamically loaded in `ImportWizard` for file reading + XLSX templates. Excel output applies spreadsheet-formula protection.
- Schedule editor `entriesBySlot` memoization + session/slot maps; schedule editor avoids per-cell full-array filtering.
- **Worker transfer:** `compactScheduleResult` removes recomputed `explanation` trees before `postMessage`; placements, `occupiedSlots`, `unscheduled`, violations, score, stats, seed/mode remain; **Explain Why** recomputes on demand. Server `POST /api/generate` remains fallback above `SERVER_SOLVE_SESSION_THRESHOLD` (500); engine itself remains worker + server.
- Scheduling-engine **1000-session unit benchmark** covers Welsh–Powell + DSATUR + backtracking + validation. **Browser responsiveness, cancel, memory, render, export, Conflict Graph, and heartbeat checks** are required release checks, not claims inferred from unit runtime.
- Bundle baseline before Phase 8: shared **103 kB**; `/data/import` **322 kB**; `/schedules/[id]` **333 kB**; `/schedules/[id]/edit` **267 kB**; `/benchmark` **259 kB**; Conflict Graph **153 kB**. Re-run `npm run build` + `npm run analyze`-equivalent inspection and record after sizes; `npm run check:client-secrets`.
- `npm run analyze` is not claimed unless configured in the build environment; `npm run build` prints route + First Load JS sizes.

### Security review and fixes

1. **RLS inventory:** all 23 application tables have `ENABLE ROW LEVEL SECURITY` + policies. `tests/unit/rls-coverage.test.ts` checks migration coverage; live pgTAP/cross-tenant tests must run on a fresh Supabase test database. Viewer read-only; scheduler/admin writes; admin-only organization/member/invitation/audit; organization membership; self profiles; schedule locks; `audit_log` trusted writes; token-scoped `get_public_schedule` only published + projected fields.
2. **Phase 8 migration `20261210000300_phase8_security.sql`:** organization-scoped reference triggers for rooms, unavailability, preferences, students, enrollments, sessions, session groups, schedule parents/entries/runs; rejects `cross_organization_reference`; checks pre-existing invalid references; scrubs AI audit metadata to bounded scalar allowlisted keys. No applied migration is edited.
3. **AI + import rate limits:** existing per-user per-feature sliding AI 20/min; new per-process `applyRateLimiter` (30/min); `advisorRateLimiter` (30/min incoming); `importRateLimiter` (30 previews/min); `importCommitRateLimiter` (10 commits/min); stable `aiRateLimited` / `rateLimited`, `retryAfterSeconds`, HTTP 429 + `Retry-After` where applicable. `/api/ai/*` request JSON is byte-capped + `requestTooLarge`; `/api/generate` request JSON is capped; import rows/keys/cells/schema are bounded.
   - Current shared limiting is **per-process**, matching existing documented serverless limitations. For strict multi-instance production quotas, back `lib/security/rate-limit` with atomic Postgres/Upstash shared storage. Rate limits are not a substitute for RLS.
4. **Input/output sanitization:** strict zod; trim + max lengths; UUID; safe redirects; organization + foreign-key checks; safe own-property import reads; no raw HTML; React escaping; safe generated filenames; safe iCal/CSV escaping; **spreadsheet formula injection protection** for CSV + Excel cells beginning `=`, `+`, `-`, `@`, tab/CR, with leading-whitespace checks; no secrets/PII in AI; `sanitizeForAi`, `sanitizeImportRowsForAi`, sensitive-field mask/drop, aggregate-only chat, audit allowlist.
5. **No secrets in client bundle:** `server-only`, Supabase server/admin separation, `NVIDIA_API_KEY` server-only, no `NEXT_PUBLIC_*` secrets, no `dangerouslySetInnerHTML`; `scripts/check-client-secrets.mjs`; scans `.next/static`; checks actual env secret values + secret patterns + assignment patterns without printing values. `.env.local` / `.env` are not read by checks.
6. **Security headers:** `nosniff`, deny frame, strict-origin referrer, restrictive permissions, production HSTS. Apply CSP carefully in deployment after testing Next, Supabase, fonts, Realtime, images. Verify CSRF origin for cookie-authenticated custom POST routes in deployment review; Next server actions retain framework CSRF checks.
7. **Required security tests:** `tests/unit` covers formula injection, worker compaction, env checks, rate limiting, RLS coverage, messages, existing zod + AI privacy + advisor engine validation + safe redirects. Live tests must cover per-table cross-tenant + role + anonymous + public-share + `SECURITY DEFINER`, malicious imports/AI, invalid inputs, oversized body, rate-limit concurrency, secret scan.

### e2e + verification matrix

**Required real-Supabase e2e** `tests/e2e/phase8-live.spec.ts`, enabled with `PLAYWRIGHT_LIVE=1`, covers:

1. unique **signup** + organization onboarding;
2. **import data** with real CSV; mapping; preview; valid/invalid rows; commit; verify imported records;
3. **generate timetable**; choose Auto/DSATUR + seed; verify result + no hard violations + persistence;
4. **drag-and-drop edit with conflict**; invalid target + reasons + no mutation; valid move; restore; **keyboard-move conflict** + valid move; undo/redo; locked; test hooks;
5. **export PDF**; download `.pdf`; `%PDF`; non-empty; Arabic + English + per-view; verify lazy `jspdf`;
6. **language switch** en/ar; `dir`, `lang`, persisted preference; route + content; no missing keys;
7. **public share link**; publish confirmation; token; incognito anonymous; `/en/share/[token]` + `/ar/share/[token]`; read-only; no personal data; unpublish revocation; invalid token.

**Phase 8 unconfigured e2e** `tests/e2e/phase8.spec.ts` checks all routes in en/ar × light/dark × mobile/tablet/desktop; `dir`; no horizontal page overflow; no console/page errors; loading/empty/error source coverage; keyboard; reduced motion; `h1`; responsive. Conditional unconfigured tests in existing `public.spec.ts` only run when Supabase is not configured; live tests are explicitly enabled.

**Full verification**

```bash
npm run check:env
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run test:e2e:phase8
npm run test:rls            # when proposed; or supabase test db against a clean test DB
npm run build
npm run check:client-secrets
npm run check:env
```

Both language + theme + viewport checks must inspect actual rendered output, not only static CSS. Record any skipped live Supabase / NVIDIA checks honestly.

---

## Layout and visual fix pass (post–Phase 8)

Layout-only pass; the scheduling engine, database schema, and API behavior are unchanged.

- **Dashboard stat cards** now center icon/number/label with even padding inside a fixed minimum height (previously `CardContent`'s `pt-0` let the number touch the card's top edge).
- **Generator input preview** is one slim row (session count + worker/server route). Identical mapper warnings are grouped into one line with a count (`lib/generation/warnings.ts`) inside a collapsible section that defaults to collapsed when there are more than two grouped lines.
- **Full-height shell**: the app shell is a `min-h-dvh` flex column and `main` is `flex-1`, so short pages no longer leave a dead block and long pages keep a single page scrollbar; inner scroll regions (schedule grid, data/constraints tables, version compare) own their scrolling with viewport-relative caps (`calc(100dvh-…)`) instead of fixed `vh` heights. The old editor gap came from the Rooms/Unscheduled side column being taller than the `max-h-[75vh]` grid in a stretched CSS grid row.
- **Schedule editor workspace**: slim sticky toolbar (back, undo/redo, autosave/refresh state, validation badges, re-optimise, keyboard-move toggle, versions/graph, panel toggle), a grid that fills the remaining viewport with its own scroll and sticky day/period headers, a compact selected-session strip, strong green/red drop-target rings with a heavier hover ring, and a tabbed Rooms/Unscheduled panel (with search) that is inline on desktop and a bottom sheet below `lg`. The editor route opts out of the padded page container in the shell.
- **Benchmark charts**: legend rendered below the axis with spacing; two-line x labels (size, then mode); taller charts; per-algorithm colors from `BENCHMARK_ALGORITHM_COLORS` (teal / deep gold / plum — the old `--chart-2` and `--chart-5` tokens were nearly identical golds) with matching patterned swatches in the legend and results table for color-blind legibility.
- **Conflict graph fit-to-view**: `lib/schedule/graph-fit.ts` computes the clamped, centered transform from the visible nodes' bounding box; it is applied on open, after 60 ticks and on simulation settle, on filter changes, on resize (until the user pans/zooms), and by the new Fit button / Reset view. Weak `forceX`/`forceY` centering keeps disconnected clusters together, and the canvas height is viewport-responsive.

### Follow-up: unscheduled-list overflow propagation (65-item schedule)

Reproduced at 1920×1080 with a 65-unscheduled schedule: excess document height was 6994px in both Per group and Per building views. Cause: the `UL.max-h-72.overflow-auto` inside the Unscheduled sessions card — its grid-item Card ancestor and the shell `main` flex item both had automatic minimum size (`min-height:auto`), so the list's scrollable overflow propagated to the document despite the UL's own `overflow:auto`. Fix: `min-h-0` on those ancestors plus `contain-paint` on the list itself (no body/html overflow hiding). The same lists are now windowed to 12 rendered items with Show more/less (and a search box over 20 items) via `components/paged-list.tsx`: schedule-view unscheduled sessions, editor Rooms/Unscheduled panel lists, conflict-graph neighbors, generator unscheduled table, and the versions list. Verified in Chromium at 1920×1080: excess 0px in both views, collapsed and expanded. Guards: `useListWindow`/list tests in `tests/unit/layout-fixes.test.ts` + `schedule-render-performance.test.tsx`, and `tests/e2e/schedule-view-overflow.spec.ts` (env-gated like the live spec).

### Bug-fix pass: blank scroll on the schedule view + slow editor saves

Measured with Playwright against a throwaway org seeded with the demo dataset (142 sessions), then cleaned up.

- **Blank screens of scroll**: on tall-content views (e.g. schedule view per building, public share page) `document.documentElement.scrollHeight` reached 5549px while the visible main box was 732px. Cause: the schedule grid table overflows its capped scroll container, and that overflow propagated to the document height. Fixes: `contain-paint` (with `print:contain-none`) plus `min-h-0 min-w-0` on the grid scroll container, and block (non-flex) layout for normal pages in the app shell — the flex-column chain is kept only for the editor workspace. After: share page 732px, building view equals its real content height; every other page measures within its bottom padding of visible content. Guards: containment classes asserted in `schedule-render-performance.test.tsx` and a scroll-height assertion in `phase8-live.spec.ts`.
- **Editor "Saving…" duration**: one keyboard move measured click→saved-indicator 4149ms with 6 POSTs in 6s. Server breakdown: session gate 0.5–1.5s (4 sequential queries), 15-table source load 1.6–2.8s, three full validations, a rewrite of *all* entries (flooding Realtime, each echo triggering a full state reload plus a `router.refresh()`), and moves attempted during a save were silently dropped. Fixes: moves/locks persist a single entry (`persistSingleEntry` UPDATE/INSERT; undo/redo/batched bursts still use the replace-all RPC); the candidate validation from the pre-save `validateDrop` is reused (no third pass, no reload after save); the mapped engine input is cached 30s per org+mode (`lib/generation/mapped-input-cache.ts`, primed by the editor page load, invalidated by data writes); session context fetches profile + memberships (with embedded organization) in parallel; revalidation is scoped to the acting locale; the client queues moves made during a save and persists them in one batched save, coalesces Realtime refreshes, ignores unchanged echoes, and defers refreshes during the local-write window; drag-start feedback uses a targeted graph check (`assessDropTarget`) instead of ~60 full validations (measured 1023ms → one graph build + cheap checks at 200 sessions), while commits still run full engine validation on client and server. After: optimistic paint ~140ms; cache-hit move persists server-side in ~850ms with 1 POST.
- Drive-by fix: data entity definitions pointed `emptyDescriptionKey` at a missing message (`Data.entities.emptyDescription`), which threw on every `/data/[entity]` page; it now uses the shared `Data.emptyDescription`.

---

## Five-minute demo

Run `npm run demo`, or:

```bash
cp .env.example .env.local
# Fill NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY.
# SUPABASE_SERVICE_ROLE_KEY is server-only; apply all migrations in filename order.
# Optional NVIDIA_API_KEY is server-only; scheduling works without it.
npm install
npm run check:env
npm run dev
```

- **Minute 0–1:** `/en/signup`; organization onboarding; choose Arabic/English + light/dark.
- **Minute 1–2:** `/en/data`; **Load demo data** into an empty workspace.
- **Minute 2–3:** `/en/generate`; timetable; **Auto** or **DSATUR**; seed `42`; generate; inspect conflicts + unscheduled.
- **Minute 3–4:** `/schedules/<id>/edit`; keyboard or drag move; see conflict; fix; undo/redo; lock; re-optimise; inspect Conflict Graph.
- **Minute 4–5:** `/schedules/<id>/versions`; save + publish; copy public link; export **PDF**; switch `/ar`; share `/ar/share/<token>`; verify public read-only.

**CLI seeding** `npm run seed:demo -- --org-id <uuid>` uses `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, optional `SUPABASE_URL`, `SEED_ORG_ID`, `ORG_ID`; it refuses non-empty workspaces; `--exam-only` backfills exam demo data. `npm run seed:generate` regenerates synthetic data only.

---

## Vercel deployment guide

1. **Repository + project:** push to Git; import `Oustime` into Vercel; choose Node.js supported by Next.js 15 (Node 22 LTS recommended); package manager npm; install `npm ci`; build `npm run build`; output Next.js; root project directory; production + preview + development environment separated; run `npm run check:env`, lint/typecheck, unit + e2e + build in CI.
2. **Supabase:** create project; apply **every migration in filename order** listed above; `supabase db push` or Supabase SQL editor; verify RLS; create/verify avatar + organization-logo Storage; enable Realtime `schedule_entries`, `schedules`, `sessions`; backups; extensions; test database; don’t edit applied migrations.
3. **Supabase Auth:** Site URL `https://<domain>`; redirects `http://localhost:3000`, `http://localhost:3000/auth/callback`, `https://<domain>`, `https://<domain>/auth/callback`; email confirmation + reset; optional Google provider; Google OAuth redirect `https://<project-ref>.supabase.co/auth/v1/callback`; app callback `/auth/callback`; safe `next`.
4. **Vercel environment variables:**
   - `NEXT_PUBLIC_SUPABASE_URL` = Supabase Project URL;
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = Supabase anon/public key;
   - `SUPABASE_SERVICE_ROLE_KEY` = **server-only secret**;
   - `NEXT_PUBLIC_SITE_URL` = `https://<domain>` (no trailing slash; local `http://localhost:3000`);
   - `NVIDIA_API_KEY` = **server-only secret**, optional;
   - `NVIDIA_MODEL` = `nvidia/nemotron-3-ultra-550b-a55b`;
   - `NVIDIA_BASE_URL` = `https://integrate.api.nvidia.com/v1`, or self-hosted `/v1`;
   - no `NEXT_PUBLIC_NVIDIA_*`, `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`, service role in client, NVIDIA key in client, secrets in `.env.example`, secrets in Git.
     Never rename `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` accidentally; `SUPABASE_URL` is only a seed fallback, `SUPABASE_SERVICE_ROLE_KEY` is server-only.
5. **Deploy + smoke test:** signup/login/reset; organization; members; import; generate; edit + keyboard; conflict; versions; publish; public share incognito; PDF; Excel/CSV/iCal; Arabic + English; light + dark; mobile + tablet + desktop; AI only if key; no secrets in browser network/JS; error + retry; logs sanitized.
6. **Production hardening:** HTTPS; custom domain; secret rotation; safe environment scoping; `Referrer-Policy`; `X-Content-Type-Options`; `X-Frame-Options` / CSP; HSTS; rate limits; strict multi-instance shared rate limiter; Supabase RLS re-test; service-role key restricted; Supabase service role not used for ordinary user operations; request size; backups; monitoring; Vercel CPU/duration for 1000-session `POST /api/generate`; consider a queue + separate worker for very large/1000+ production runs while preserving UI responsiveness; NVIDIA 60 s timeout + retries + per-user limits; no student PII to AI.
7. **Upgrade:** create new migration; apply in order; re-run diagnostics for `20261210000300`; check generated types; redeploy; verify env `.env.example`; restart after NVIDIA changes; rollback by new forward migration, not rewriting applied history.

---

## License

Private project. All rights reserved.
