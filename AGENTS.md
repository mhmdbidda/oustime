# Smart Scheduler: Agent Rules

## Project
Smart Timetable and Exam Scheduler for universities. Full spec is in `SPEC.md`. Build the complete app, not an MVP. No stubs, mocks, or TODOs.

## Stack (fixed)
- Next.js 15 (App Router), TypeScript strict, Tailwind, shadcn/ui
- Supabase (Postgres, Auth, RLS, Storage, Realtime)
- Gemini API via @google/genai, server-side only
- next-intl (Arabic RTL + English LTR)
- TanStack Query, Zustand, react-hook-form, zod, Recharts, d3-force
- Vitest (unit), Playwright (e2e)

## Structure
- `app/` routes and pages
- `components/` UI
- `lib/scheduler/` pure TS engine (no UI or DB imports)
- `lib/supabase/` clients and queries
- `lib/ai/` Gemini helpers
- `messages/` ar.json, en.json
- `supabase/migrations/` SQL
- `tests/` unit and e2e

## Workflow
1. Read `SPEC.md` before starting.
2. Work on ONE phase only, the one I name. Do not start the next phase.
3. After the phase, run: lint, type-check, tests, build. Fix every failure.
4. Stop and report: what was built, test results, and any decisions made.
5. Do not rewrite finished files unless a bug requires it.

## Code rules
- No `any`. Validate all inputs with zod on the server.
- Never expose GEMINI_API_KEY or SUPABASE_SERVICE_ROLE_KEY to the client.
- Use logical CSS properties (ms-, me-, ps-, pe-) so RTL works everywhere.
- Every user-facing string goes through next-intl (Arabic and English).
- The scheduling engine is the source of truth. Gemini only assists, never generates the schedule.
- Never send student personal data to Gemini.
- Every page needs loading, empty, and error states.

## Decisions
If something is ambiguous, choose the more complete option and note it in README.md. Do not ask questions unless blocked.
