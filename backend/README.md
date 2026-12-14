# LabPulse Backend

Express 5 + Mongoose 9 API on MongoDB Atlas: JWT auth in an **HttpOnly cookie**, role-based access (`student` / `admin`), computer inventory, hourly-slot bookings with server-side overlap prevention, issue tracking, and rate-limited auth endpoints.

Deployed to **Render** with `backend/` as the root directory — see the root [DEPLOYMENT.md](../DEPLOYMENT.md).

## Setup

```bash
cp .env.example .env   # fill in MONGO_URI (+ JWT_SECRET; ADMIN_* only for first-boot seeding)
npm install
npm run dev            # nodemon → http://localhost:5001 (PORT env overrides)
npm start              # production: node server.js
npm test               # node:test integration suite
```

Local dev needs the frontend origin allowed — `CORS_ORIGIN` defaults to `http://localhost:5173`.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `MONGO_URI` | **Yes** | Atlas connection string |
| `PORT` | No (default `5001`) | Render injects it |
| `JWT_SECRET` | **Yes in production** | Startup fails fast without it when `NODE_ENV=production` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | No | Seeds the first admin when none exists (12+ char password); missing values warn and skip |
| `CORS_ORIGIN` | No (default `http://localhost:5173`) | Comma-separated credentialed origins; must list the deployed frontend origin exactly |
| `NODE_ENV` | No | `production` on Render (Secure cookies, trust proxy) |

> Never commit `.env` — only `.env.example` (placeholders) is tracked.

## First admin

- **Env seeding:** set `ADMIN_EMAIL`/`ADMIN_PASSWORD`; on boot, if no admin exists, one is created.
- **Local script:** stop the dev server, then `node scripts/create-admin.js` — hidden password prompt, refuses if the email or any admin exists, never writes `.env`.

## API

Auth: `labpulse_token` HttpOnly cookie (or `Authorization: Bearer <token>` for non-browser clients). Errors: `{ "message": "…" }` with 400/401/403/404/409/429/500.

| Method & path | Auth | Description |
|---|---|---|
| `POST /auth/register` · `POST /auth/login` · `POST /auth/logout` | public / any | Student registration, sign-in (sets cookie), sign-out |
| `GET /auth/me` | signed-in | Current user |
| `GET /computers` | signed-in | List computers |
| `POST /computers` · `PUT /computers/:id` · `DELETE /computers/:id` | **admin** | Manage inventory |
| `POST /bookings` | signed-in | Book one hourly slot 09:00–18:00; validates date/slot, rejects overlaps (409); identity forced from token |
| `GET /bookings/mine` | signed-in | Caller's bookings |
| `GET /bookings/availability?computer=&date=` | signed-in | Taken slots for a computer + date |
| `DELETE /bookings/:id` | owner / admin | Soft-cancel; frees the slot |
| `GET /bookings` | **admin** | All bookings |
| `POST /issues` | signed-in | Report an issue (`reported`) |
| `GET /issues` · `PATCH /issues/:id` | **admin** | List · set status (`reported`/`in-progress`/`resolved`) |
| `GET /health` | public | Health check |

Passwords must be ≥12 characters (bcrypt-hashed by the `User` model).

## Booking rules

- Slots are fixed 1-hour blocks starting on the hour, 09:00–18:00; end time is derived server-side.
- `Computer.status` is admin-managed and **never** changed by bookings — a `maintenance` computer cannot be booked; otherwise availability is decided purely by existing bookings.
- Overlap check: any active booking for the same computer + date whose interval intersects the requested slot → 409.
- Cancelled bookings free their slot.

## Testing

```bash
npm test   # 40 integration tests (node:test + node:assert/strict)
```

Suites (`tests/`): `auth.test.js` (HTTP auth + RBAC), `create-admin.test.js` (bootstrap script core), `booking.test.js` (booking matrix incl. double-book 409, cancel permissions), `issues.test.js` (issue status lifecycle). They boot the real app on an ephemeral port against the configured MongoDB, create uniquely-tagged fixtures, and delete only their own artifacts in teardown. The create-admin happy paths skip by design once a real admin exists.

## Structure

```
config/       db connection · JWT secret resolution
middleware/   authMiddleware (cookie/Bearer → DB user) · adminMiddleware · rateLimit
models/       User · Computer · Booking · Issue
routes/       authRoutes · computerRoutes · bookingRoutes · issueRoutes
scripts/      create-admin.js (one-time local admin bootstrap)
tests/        integration suites
server.js     app factory (no listen/connect on import) · seeding · /api/health
```

## Deployment (Render)

Root directory `backend/` · build `npm install` · start `npm start` · health check `/api/health`. Set `MONGO_URI`, `JWT_SECRET`, `NODE_ENV=production`, and `CORS_ORIGIN` (the Vercel origin) in Render's environment. Full steps: [../DEPLOYMENT.md](../DEPLOYMENT.md).
