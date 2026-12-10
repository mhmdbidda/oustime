# Smart Scheduler: Full Specification

## 1. Role and Goal

You are a senior full-stack engineer. Build a **complete, production-ready web application** called **Smart Scheduler** that automatically generates clash-free class timetables and exam schedules for a university. The core is a graph-coloring and backtracking engine. Do not stub, mock, or leave TODOs: every page, API, table, and feature below must work end to end. Work phase by phase, run lint, type-check, tests, and build after each phase, and fix all failures before moving on.

## 2. Tech Stack (fixed)

- **Next.js 15** (App Router), **TypeScript strict**, **Tailwind CSS**, shadcn/ui, lucide-react
- **Supabase**: Postgres, Auth (email/password + Google), Row Level Security, Storage, Realtime
- **NVIDIA NIM API**, called **only on the server** (route handlers). Model name from env `NVIDIA_MODEL` (default `nvidia/nemotron-3-ultra-550b-a55b`)
- State: TanStack Query + Zustand; Forms: react-hook-form + zod; Charts: Recharts; Graph view: SVG/canvas force layout (d3-force)
- i18n: **next-intl** with Arabic (RTL) and English (LTR), switchable, persisted per user
- Export: jsPDF/pdf-lib (PDF), SheetJS (Excel), CSV. Tests: Vitest (unit) + Playwright (e2e)
- Deploy target: Vercel. Env vars: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, NVIDIA_API_KEY, NVIDIA_MODEL. Provide `.env.example` and never expose secret keys to the client.

## 3. Core Concept

- Each **session** (a lecture, lab, section, or exam) is a **node**. An **edge** links two sessions that cannot share a time slot (same doctor, same student group, shared enrolled students, or an explicit user conflict).
- **Colors = time slots** (day + period). A valid coloring = a clash-free schedule.
- **Rooms** are a second layer: after slots are assigned, assign rooms by capacity, type (hall/lab), and availability using a matching/greedy pass, with backtracking repair.
- Two modes: **Timetable mode** (weekly recurring) and **Exam mode** (date range, one exam per student per slot, optional max exams per student per day, gap between exams, invigilators).

## 4. Scheduling Engine (pure TypeScript module, no UI deps)

Put it in `/lib/scheduler`, fully unit-tested, runnable in a Web Worker and on the server.

- Conflict-graph builder using adjacency lists and hash maps/sets; bitmasks for slot availability.
- **Algorithm 1: Welsh-Powell greedy** (degree ordering) as baseline.
- **Algorithm 2: DSATUR** with a binary heap (max saturation, tie-break by degree).
- **Algorithm 3: Backtracking** with MRV heuristic, forward checking, and constraint propagation for hard constraints (doctor/room unavailability, fixed slots, lab-only rooms, locked sessions). Include a timeout and node-limit with graceful partial result.
- **Optimization pass**: local search / simulated annealing to minimize soft-constraint penalties (gaps in group days, late slots, doctor overload, long walking between buildings, exams too close for the same student).
- Hard constraints (must hold) vs soft constraints (weighted score). Return: assignments, total score, per-constraint violations, unscheduled sessions with reasons.
- Deterministic with a seed. Report stats: runtime, nodes explored, backtracks, colors used.
- Incremental re-solve: when the user locks sessions or edits one, re-solve only the affected component, not everything.

## 5. Database (Supabase Postgres + RLS)

Write SQL migrations in `/supabase/migrations` with indexes, foreign keys, and RLS. Multi-tenant by **organization**; every row carries organization_id. Tables:

- organizations, profiles (role: admin | scheduler | viewer), memberships
- buildings, rooms (capacity, type, building_id, equipment), room_unavailability
- doctors (name, department, max_hours_per_day), doctor_unavailability, doctor_preferences
- student_groups (level, size), students (optional), courses (code, name, type, hours, level)
- enrollments (student/group to course) used to compute shared-student conflicts
- sessions (course, doctor, group(s), duration, type, locked, fixed_slot)
- time_config (days, periods, period length, breaks), exam_config (start/end dates, slots per day, min gap)
- constraints (type, scope, weight, hard/soft, params jsonb)
- schedules (name, mode, status, version, created_by), schedule_entries (session, slot, room), scheduler_runs (algorithm, stats, score, seed), audit_log
- RLS: users only access their organization; viewers read-only; scheduler/admin write. Seed script with a realistic demo university dataset (about 40 doctors, 60 courses, 25 groups, 30 rooms) in Arabic and English.

## 6. Pages and Features (all required)

- **Auth**: sign up, login, Google OAuth, password reset, organization onboarding, invite members with roles.
- **Dashboard**: counts, latest schedules, conflict health, quick actions.
- **Data management**: full CRUD with search, filters, pagination, validation for doctors, rooms, buildings, groups, courses, sessions, enrollments, unavailability. **CSV/Excel import** with column mapping, preview, error report, and downloadable templates.
- **Constraints editor**: add hard/soft rules (doctor unavailable, max consecutive periods, no exams after X, room type required, preferred days) with weights.
- **Generator**: choose mode, algorithm (Greedy / DSATUR / Backtracking / Auto-best), seed, time limit; run in a Web Worker with a live progress bar and cancel; show result summary.
- **Schedule views**: weekly grid per group, doctor, room, and building; exam calendar; color by course type; Arabic/English; print-friendly.
- **Manual editing**: drag and drop sessions between slots/rooms with **instant conflict validation**, red/green drop targets, undo/redo, lock/unlock sessions, then re-optimize the rest.
- **Conflict Graph Visualizer**: interactive graph colored by slot, click a node to see its neighbors and why it cannot use a slot.
- **Explain Why**: for every placement, show the reasoning (blocked slots, conflicting neighbors, constraint hits, alternatives and their cost).
- **Benchmark page**: run Greedy vs DSATUR vs Backtracking on generated datasets (50, 200, 1000 sessions); charts for runtime, colors used, score, backtracks; export results.
- **Versions**: save, compare (diff view), restore, and publish schedules; public read-only share link per published schedule.
- **Exports**: PDF (per group/doctor/room, Arabic-safe fonts), Excel, CSV, and iCal for calendars.
- **Settings**: language, theme (dark/light), organization, roles, API usage.
- **Realtime**: Supabase Realtime so two schedulers editing the same schedule see updates and locks.

## 7. NVIDIA NIM Integration (server-side only)

NVIDIA assists the user but **never** generates the schedule itself. The deterministic engine is the source of truth. Implement these via Next.js route handlers with zod-validated structured JSON output, retries, rate limiting per user, and clear error states:

- **Natural-language constraints**: user types "Dr. Ahmed can't teach on Sunday and Monday mornings" (Arabic or English); NVIDIA returns structured constraint JSON; show a preview and let the user confirm before saving.
- **Explain Why (narrative)**: convert the engine's reasoning data into a short plain-language explanation in the user's language.
- **Conflict resolution advisor**: for unscheduled sessions, suggest concrete fixes (swap, add slot, change room) ranked by impact; each suggestion has an Apply button that runs through the engine's validator.
- **Scheduling assistant chat**: ask questions like "which doctors are overloaded?" or "move all level 2 labs to the afternoon"; NVIDIA answers using tool/function calling over read tools and proposes changes that need user approval.
- **Data cleanup**: during import, NVIDIA suggests fixes for messy names, duplicates, and Arabic/English mismatches.
- Never send personal student data to NVIDIA; send only IDs and anonymized aggregates. Log AI calls (without keys) in audit_log.

## 8. UI and UX

- Modern, clean, responsive (mobile to desktop), full RTL support with logical CSS properties, accessible (keyboard, ARIA, contrast).
- Loading skeletons, empty states, toasts, confirm dialogs, optimistic updates, and error boundaries everywhere.
- Polished design system with consistent spacing and typography; Arabic font (Cairo or Tajawal) and Latin font (Inter).

## 9. Quality Requirements

- Vitest unit tests for graph builder, each algorithm, constraint checks, room assignment (include edge cases: complete graphs, unsatisfiable inputs, locked sessions). Property test: every output has zero hard-constraint violations.
- Playwright e2e for: signup, import data, generate timetable, drag-and-drop edit with conflict, export PDF, language switch.
- Strict TypeScript, ESLint, Prettier, no `any`. Server-side validation for every mutation. Handle large inputs (1000+ sessions) without freezing the UI.
- Security: RLS verified with tests, input sanitization, rate limits on AI and import routes, no secrets in client bundle.

## 10. Build Order

- **Phase 1**: project setup, design system, i18n/RTL, Supabase schema, migrations, RLS, auth, onboarding.
- **Phase 2**: data management CRUD and CSV/Excel import with templates and seed data.
- **Phase 3**: scheduling engine with all algorithms, constraints, room assignment, and full tests.
- **Phase 4**: generator page with Web Worker, schedule views, exports.
- **Phase 5**: drag-and-drop editing, locking, undo/redo, versions and diff, realtime.
- **Phase 6**: conflict graph visualizer, Explain Why, benchmark page.
- **Phase 7**: NVIDIA NIM features (constraints parser, advisor, chat, import cleanup).
- **Phase 8**: polish, accessibility, e2e tests, README (setup, env, architecture, algorithm notes), Vercel deployment guide.

## 11. Rules

- Make sensible decisions and document them in README. If something is ambiguous, choose the option that gives the more complete feature.
- Keep the repo clean: clear folder structure (app, components, lib/scheduler, lib/supabase, lib/ai, messages, supabase/migrations, tests).
- At the end, run lint, type-check, all tests, and a production build, and report the results with a short list of how to run and demo the app.
