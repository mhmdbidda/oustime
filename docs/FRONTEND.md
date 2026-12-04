# Frontend documentation

Next.js 15 (App Router) + TypeScript + Tailwind CSS v4 + shadcn/ui.

## Run

Run the following commands from the repository root:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:8080`. Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` to use a different backend URL.

Run tests and build checks from the `frontend/` directory:

```powershell
npm test
npx tsc --noEmit
npm run build
```

## Structure

- `src/app/` — routes: `/`, `/data`, `/timetable`, `/rooms`, `/import`, `/settings`, `/auth`
- `src/components/` — feature screens and UI components (unchanged design)
- `src/hooks/`, `src/lib/`, `src/messages/` (Arabic / English), `src/types/`

The API base URL comes from `NEXT_PUBLIC_API_URL` (default `http://localhost:8000`).
See [API_CONTRACT.md](API_CONTRACT.md) for the backend contract.
