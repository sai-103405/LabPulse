# LabPulse Frontend

React 19 + Vite 8 single-page app for the LabPulse dashboard — premium navy/violet SaaS UI with local lab photography, card-based inventory, a visual hourly slot picker, and a real-data admin analytics panel. Deployed to **Vercel** with `frontend/` as the project root (see the root [DEPLOYMENT.md](../DEPLOYMENT.md)).

## Pages & access

| Route | Who | Notes |
|---|---|---|
| `/login` | signed-out | Split-screen photo layout; redirects to `/dashboard` when already signed in |
| `/register` | signed-out | Student accounts only; auto-signs-in on success |
| `/dashboard` | signed-in | Protected route. Students: browse, book slots, report issues, manage own bookings. Admins: full inventory CRUD + analytics |

Auth is an **HttpOnly cookie** (`labpulse_token`) — the frontend never sees or stores a token. All API calls go through `src/lib/api.js` with `credentials: "include"`; a `401` clears the local user and returns to `/login`.

## Key UI

- **Dashboard** — sticky glass topbar (user chip + role badge), hero with lab photo + inline stats, icon stat cards, responsive inventory **card grid** with status pills (Book hidden for `maintenance` computers).
- **Booking** — modal with date navigation (prev/next day + native date input) and a slot-tile grid: available / selected / taken / passed states for the nine hourly slots (09:00–18:00). Taken slots are fetched per computer+date; the server still enforces overlap (409).
- **Admin analytics** (admins only) — SVG status donut, 7-day bookings bar chart, pending/resolved issue counts with a working status toggle (`reported → in-progress → resolved`), recent bookings. Real API data only — no mocks.
- **Imagery** — photos live in `public/assets/` (optimized JPEG, served statically); every image degrades gracefully to a gradient if it ever fails to load.

## Setup

```bash
cp .env.example .env   # VITE_API_URL=http://localhost:5001
npm install
npm run dev            # http://localhost:5173
```

The backend must be running for sign-in/data (see [../backend/README.md](../backend/README.md)).

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `VITE_API_URL` | **Yes** | Backend origin, no trailing slash. Baked in at build time — changing it requires a rebuild/redeploy |

> Never commit `.env` — only `.env.example` (placeholder) is tracked. On Vercel, set `VITE_API_URL` in project Environment Variables instead.

## Scripts

```bash
npm run dev     # Vite dev server
npm run lint    # oxlint — must be clean
npm run build   # production build → dist/
```

## Structure

```
public/assets/     local lab photography (auth-lab, dashboard-hero, lab-detail)
src/
  pages/           Login · Register · Dashboard
  components/      AuthVisual (photo panel) · ProtectedRoute
  context/         AuthContext · useAuth · auth-context
  lib/             api.js — credentialed fetch client (auth/computers/bookings/issues)
  App.css          design-system styles (navy/violet tokens, responsive breakpoints)
  index.css        base styles + theme tokens
```

## Deployment (Vercel)

Root directory `frontend/` · framework Vite · set `VITE_API_URL` to the deployed backend origin, then redeploy. `vercel.json` handles SPA fallback routing. Full steps: [../DEPLOYMENT.md](../DEPLOYMENT.md).
