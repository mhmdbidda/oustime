# Timetable Generator — Frontend (Next.js)

Next.js 15 (App Router) + TypeScript + Tailwind CSS v4 + shadcn/ui.

## Run

```bash
npm install        # or bun install
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL to the backend URL
npm run dev        # http://localhost:8080
npm run build && npm start
npm test
```

## Structure

- `src/app/` — routes: `/`, `/data`, `/timetable`, `/rooms`, `/import`, `/settings`, `/auth`
- `src/components/` — feature screens and UI components (unchanged design)
- `src/hooks/`, `src/lib/`, `src/messages/` (Arabic / English), `src/types/`

The API base URL comes from `NEXT_PUBLIC_API_URL` (default `http://localhost:8000`).
See `../API_CONTRACT.md` for the backend contract.
