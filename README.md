# Smart Scheduler

Smart Timetable and Exam Scheduler for universities. The product combines a deterministic scheduling engine with a bilingual workspace for academic data, constraints, publishing, and sharing.

This repository is being built in phases. **Phase 1 is complete**: project foundation, design system, Arabic/English localization with full RTL, database schema and row-level security, authentication, onboarding, the authenticated app shell, dashboard, and settings. **Phase 2 is complete**: academic data management (CRUD with search, filters, and pagination for buildings, rooms, doctors, student groups, students, courses, sessions, enrollments, and doctor/room unavailability), CSV/Excel import with column mapping, preview, error reports, and downloadable templates, plus a bilingual demo dataset (~40 doctors, 60 courses, 25 groups, 30 rooms). The scheduling engine belongs to later phases.

---

## Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 15 (App Router), React 19, TypeScript strict |
| Styling | Tailwind CSS v3, shadcn/ui primitives, CSS variables |
| Backend | Supabase Postgres, Auth, Row Level Security, Storage, Realtime |
| AI (later phases) | Gemini through `@google/genai`, server-side only |
| Localization | next-intl, English and Arabic, logical CSS properties |
| Forms | react-hook-form, zod (shared client/server schemas) |
| Data fetching | TanStack Query, server components, server actions |
| Client state | Zustand |
| Charts / graphs (later phases) | Recharts, d3-force |
| Testing | Vitest + Testing Library, Playwright |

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

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes for live features | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes for live features | Public anon key, protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional | Server-only operations that cannot use RLS |
| `GEMINI_API_KEY` | Later phases | Server-only Gemini access |
| `GEMINI_MODEL` | Later phases | Defaults to `gemini-2.5-flash` |
| `NEXT_PUBLIC_SITE_URL` | Yes in production | Base URL for OAuth redirects and shareable invite links |

`SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` must never be imported by client components. The admin client lives in `lib/supabase/admin.ts` and is guarded by `server-only`.

---

## Supabase setup

1. Create a Supabase project.
2. Run the SQL files in `supabase/migrations/` **in filename order**:
   - `20261209000100_initial_schema.sql` — tables, enums, indexes, constraints, updated-at triggers, organization bootstrap.
   - `20261209000200_rpc_audit_rls.sql` — helper functions, audit logging, last-admin protection, `create_organization`, `accept_invitation`, and all RLS policies.
   - `20261209000300_storage.sql` — `avatars` and `organization-logos` buckets with owner/admin policies.
   - `20261209000400_data_management.sql` — audit triggers for academic data tables, the atomic `save_session(...)` RPC (session row plus group links), and the `seed_demo_data(organization_id, dataset)` RPC.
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
- Fonts: Inter for Latin, Cairo for Arabic, loaded through `next/font/google`.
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
  scheduler/                pure scheduling engine (reserved for later phases)
  ai/                       server-only Gemini helpers (reserved for later phases)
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

## Roles and permissions

| Capability | Admin | Scheduler | Viewer |
| --- | --- | --- | --- |
| View workspace data | Yes | Yes | Yes |
| Create/edit academic data | Yes | Yes | No |
| Edit organization settings | Yes | No | No |
| Invite members | Yes, any role | Yes, scheduler/viewer only | No |
| Change roles / remove members | Yes | No | No |
| Publish/share schedules | Yes | Yes | No (read-only) |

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
npm run seed:demo    # load demo dataset into an organization (-- --org-id <uuid>)
npm run seed:generate # regenerate the demo dataset JSON
npm run format       # Prettier
```

First-time Playwright setup:

```bash
npx playwright install chromium
```

Unit tests cover catalog parity and ICU placeholders, error-code coverage, role and last-admin rules, every zod schema (including the Phase 2 entity schemas and form mapping), import header mapping, Arabic/English scalar parsing, row normalization with reference resolution and duplicate detection, entity-definition translation coverage, demo-dataset integrity (volumes, bilingual names, referential integrity), locale helpers, validation message mapping, action error mapping, and UI utilities. Playwright covers locale routing, English/Arabic landing pages, LTR/RTL attributes, auth screens, localized 404, and the unconfigured dashboard/settings states. E2E runs serially because the Next dev server compiles routes on demand and shares the `.next` cache.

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
12. **Phase 1 scope.** Phase 1 deliberately excluded the scheduling engine UI, academic data CRUD, constraints management, schedule generation, publishing/export, Gemini features, and demo seed data; Phase 2 delivered the data items, and the rest remains for later phases.
13. **Phase 2 data layer decisions.** One metadata-driven resource UI (`lib/data/entities.ts`) renders all ten sections so search, filters, pagination, and forms behave identically; dialogs submit `FormData` to server actions validated by the shared zod schemas (no duplicated client schemas). Reference ownership is re-validated on the server beyond RLS, sessions save through the atomic `save_session` RPC, and academic tables write to `audit_log` via triggers. Import parsing (SheetJS) and column mapping run in the browser, but normalization and all writes happen on the server; templates and error reports are generated client-side from the same import definitions.
14. **Demo dataset.** `supabase/seed/demo-dataset.json` is generated by `scripts/generate-demo-dataset.mjs` (40 doctors, 60 courses, 25 groups, 30 rooms, 142 sessions, 188 enrollments, bilingual names throughout) and loaded atomically through the `seed_demo_data` RPC, which refuses to run when academic data already exists. The in-app button and `npm run seed:demo` share the same dataset and RPC.

---

## Security notes

- RLS is the primary authorization boundary; server actions repeat role checks for clear errors but never bypass RLS with the service-role key for user operations.
- The service-role client is server-only and currently used only where an operation cannot be expressed through RLS (for example resolving an invitation by token).
- All redirect targets pass through `safeRedirectPath` to block open redirects and control characters.
- Input is validated with zod on the server; UUIDs and invite tokens are format-checked before queries.
- Student personal data must never be sent to Gemini. The AI layer is not enabled in this phase.
- HTML is rendered through React escaping; no user-provided HTML is injected.

---

## License

Private project. All rights reserved.
