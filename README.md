# Oustime

**Clash-free university timetables & exam schedules.**

Oustime is a bilingual (English + Arabic, full RTL) scheduling workspace for universities. It turns your courses, doctors, rooms, student groups, and sessions into valid weekly timetables and exam calendars using a deterministic graph-coloring engine — with every constraint checked and every placement explained. Scheduling offices can edit by drag-and-drop, lock what works, version and publish, share public links, and export to PDF, Excel, CSV, or iCal.

![Oustime landing page](docs/images/hero-landing.png)

---

## What it does

### Smart scheduling

- **Deterministic solvers:** Welsh–Powell greedy, DSATUR, backtracking with forward checking, `auto`, seeded reproducibility
- **Slot + room assignment:** multi-period sessions, room matching by capacity / type / availability, lab rooms, buildings
- **Hard constraints:** doctor & room unavailability, fixed/locked slots, clash-free shared doctor / group / student
- **Soft scoring:** minimize idle gaps, late slots, walking distance, doctor overload; per-doctor, per-group, per-session constraints
- **Exam mode** (date-range exams, one exam per student per slot, daily limits, minimum gap, invigilation) and **timetable mode**
- **Simulated-annealing optimization**, **incremental re-solve**, **conflict graph**, **Explain Why**, **benchmarks**

### Schedule views & editing

- Weekly grids per **student group, doctor, room, or building**; exam calendar; print-friendly
- **Drag-and-drop** + keyboard editing, instant conflict validation, **undo/redo**, **session locks**
- **Versions** with history + compare, draft → published → archived, **public read-only share links**
- **Realtime** updates; print / PDF / Excel / CSV / iCal **exports** (Arabic-correct PDF)

### Academic data

- Buildings, rooms, doctors, student groups, students, courses, enrollments, sessions, constraints, availability, preferences
- **CSV / Excel import** (≤ 5 MB, ≤ 2,000 rows) with column mapping, per-row validation, error reports, English/Arabic headers, templates
- **Bilingual demo dataset**; multi-organization workspaces; roles **Admin / Scheduler / Viewer**; invitation links; audit log
- **White-label branding:** organization name (EN/AR), optional logo; Supabase **Row Level Security** on every table

### Optional AI assistance

- Natural-language constraints, Explain-Why narration, conflict-resolution advisor, scheduling assistant, import cleanup
- **AI never invents placements** — the deterministic engine validates and applies; suggestions need explicit approval
- Powered by **NVIDIA NIM**, server-side only, validated, rate-limited, privacy-filtered; fully optional

### Bilingual & accessible

- **English + Arabic**, LTR + RTL, light + dark, mobile/tablet/desktop, keyboard + screen-reader accessibility

---

## Screenshots

|                                                                             |                                                                                    |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| ![Dashboard](docs/images/dashboard.png) **Dashboard**                       | ![Generate](docs/images/generate.png) **Generate schedule**                        |
| ![Weekly timetable](docs/images/schedule-weekly.png) **Weekly timetable**   | ![Schedule editor](docs/images/schedule-edit.png) **Drag-drop editor + conflicts** |
| ![Exam calendar](docs/images/schedule-exam.png) **Exam calendar**           | ![Explain Why](docs/images/explain-why.png) **Explain Why**                        |
| ![Conflict graph](docs/images/conflict-graph.png) **Conflict graph**        | ![Versions](docs/images/versions.png) **Versions + publishing**                    |
| ![Public share](docs/images/public-share.png) **Public share**              | ![Exports](docs/images/exports.png) **Exports**                                    |
| ![Academic data](docs/images/data-overview.png) **Academic data**           | ![Data table](docs/images/data-table.png) **Search + edit + filter**               |
| ![Import wizard](docs/images/import-wizard.png) **Import wizard**           | ![Constraints](docs/images/constraints.png) **Constraints**                        |
| ![AI assistant](docs/images/ai-assistant.png) **AI assistant** _(optional)_ | ![Arabic RTL](docs/images/landing-arabic.png) **Arabic + RTL**                     |
| ![Branding](docs/images/branding.png) **Branding**                          | ![Members](docs/images/members.png) **Members + invitations**                      |
| ![Mobile + dark](docs/images/mobile-dark.png) **Mobile + dark**             | ![Landing](docs/images/hero-landing-m.png) **Landing**                               |

Social share image: `public/og-image.jpg`. Full details: [docs/HANDBOOK.md](docs/HANDBOOK.md).

---

## Tech stack

| Layer           | Technology                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------- |
| Framework       | **Next.js 15** (App Router), **React 19**, TypeScript strict                                 |
| Styling         | Tailwind CSS v3, shadcn/ui, CSS variables, logical properties (RTL)                          |
| Backend         | **Supabase** Postgres, Auth (email/password + Google), Row Level Security, Storage, Realtime |
| i18n            | **next-intl**, `en` + `ar`, locale-prefixed routes, parity-tested catalogs                   |
| Forms           | react-hook-form, **zod**, shared schemas                                                     |
| Data            | TanStack Query, server components, server actions                                            |
| Scheduling      | Pure TypeScript engine, Web Worker + server solving, rooms, explanations                     |
| Exports         | **jsPDF**, **SheetJS**, iCal, canvas rendering (Arabic shaping)                              |
| Charts / graphs | Recharts, d3-force canvas                                                                    |
| AI (optional)   | **NVIDIA NIM** (OpenAI-compatible), server-only                                              |
| Testing         | **Vitest** + Testing Library, **Playwright**                                                 |

---

## Quick start

```bash
npm install
cp .env.example .env.local   # Windows: copy .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) → `/en` or `/ar`. The app **builds and runs without Supabase credentials**; add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`, apply `supabase/migrations/` in filename order, set `NEXT_PUBLIC_SITE_URL`, then redeploy. Optional AI needs `NVIDIA_API_KEY`. See [`.env.example`](.env.example).

```bash
npm run seed:demo -- --org-id <uuid>   # bilingual demo data
```

---

## Scripts

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run seed:demo
npm run seed:generate
npm run check:env
npm run check:client-secrets
npm run format
```

## Deployment

Deploy on **Vercel** (Node.js 22 LTS); set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, optional `NVIDIA_*`; apply all migrations; verify RLS + realtime + storage + Supabase Auth URLs. Redeploy after changing `NEXT_PUBLIC_*`. See the [handbook](docs/HANDBOOK.md).

## License

Private project. All rights reserved.
