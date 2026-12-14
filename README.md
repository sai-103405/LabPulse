# LabPulse

**Smart campus computer lab management** — live inventory, bookable hourly slots, issue tracking, and admin analytics in one place.

Students sign up, browse lab computers, reserve free slots, and report problems. Admins manage the inventory and track booking trends and open issues. The first admin is created by the lab team (never via public registration) — see [First admin](#first-admin).

## Live Demo

- **Live Application:** https://lab-pulse-taupe.vercel.app
- **Backend API:** https://labpulse-backend-51td.onrender.com
- **GitHub Repository:** https://github.com/sai-103405/LabPulse

## Features

- **Authentication** — email + password (bcrypt-hashed, 12+ chars), JWT in an **HttpOnly cookie** (JavaScript never sees the token), 1-hour sessions revalidated against the DB on every request, rate-limited auth endpoints (10 req / 15 min / IP).
- **Roles** — public registration always creates `student`. Admins are seeded/scripted only.
- **Inventory** — admins add/edit/delete computers and change status (`available` / `booked` / `maintenance`); students browse a live card grid.
- **Bookings** — any signed-in user reserves one **fixed 1-hour slot** (09:00–18:00) per booking. The slot picker shows available / taken / passed slots; the server re-validates everything and rejects double-bookings (409). Bookings are tracked separately from `Computer.status`, so one computer can hold many non-overlapping slots. Students see and cancel their own bookings.
- **Issues** — students report problems per computer; admins work them through `reported → in-progress → resolved`.
- **Admin analytics** (real MongoDB data, no mocks) — computer-status donut, bookings-by-day (7 days), open/resolved issue counts, recent bookings and issues.

## Architecture (MERN)

```
┌────────────────────────────┐        ┌─────────────────────────────┐        ┌──────────────┐
│ Frontend — React 19 + Vite │  HTTPS │ Backend — Express 5 API     │  Mongoose │ MongoDB       │
│ • Pages: Login, Register,  │◄──────►│ • /api/auth, /computers,    │◄────────►│ Atlas         │
│   Dashboard (hero, cards,  │ cookie │   /bookings, /issues        │          │ • users       │
│   slot picker, analytics)  │        │ • JWT HttpOnly cookie       │          │ • computers   │
│ • No token in JS storage   │        │ • RBAC: auth + admin guards │          │ • bookings    │
└────────────────────────────┘        └─────────────────────────────┘          │ • issues      │
        Vercel (frontend/)                    Render (backend/)                └──────────────┘
```

| Layer | Stack | Folder | Deploys to |
|---|---|---|---|
| Frontend | React 19, Vite 8, React Router 7, lucide-react, hand-written CSS | `frontend/` | Vercel |
| Backend | Node ≥20, Express 5, Mongoose 9, `jsonwebtoken`, `bcryptjs`, `cookie-parser` | `backend/` | Render |
| Database | MongoDB Atlas | — | Atlas Cloud |

Auth flow: login sets the `labpulse_token` **HttpOnly cookie**; the frontend sends `credentials: "include"` on every call and never touches a token. The backend `authMiddleware` re-loads the user from MongoDB per request (so role/email changes apply immediately); `adminMiddleware` gates admin-only routes. Production additionally requires `JWT_SECRET` (fail-fast) and runs with `Secure` cookies + trust-proxy.

## Repository layout

```
LabPulse/
├── backend/            Express + Mongoose API
│   ├── routes/         auth · computers · bookings · issues
│   ├── models/         User · Computer · Booking · Issue
│   ├── middleware/     auth · admin · rateLimit
│   ├── scripts/        create-admin.js (one-time local admin bootstrap)
│   └── tests/          node:test integration suites
├── frontend/           React + Vite SPA
│   ├── public/assets/  local lab photography (optimized JPEG)
│   └── src/            pages · components · context · lib
├── README.md
└── DEPLOYMENT.md       step-by-step Atlas → Render → Vercel guide
```

## Local development

### Backend

```bash
cd backend
cp .env.example .env     # fill in MONGO_URI (+ JWT_SECRET, ADMIN_* for seeding)
npm install
npm run dev              # nodemon → http://localhost:5001
npm start                # production: node server.js
npm test                 # node:test integration suite (auth, create-admin, bookings, issues)
```

### Frontend

```bash
cd frontend
cp .env.example .env     # VITE_API_URL=http://localhost:5001
npm install
npm run dev              # Vite → http://localhost:5173
npm run lint             # oxlint
npm run build            # production build → dist/
```

## Environment variables

> **Never commit `.env` files.** Both are git-ignored; only the `.env.example` templates (placeholders) are tracked. Copy an example to `.env` and fill in real values locally/on the host.

### Backend — `backend/.env`

| Variable | Required | Notes |
|---|---|---|
| `MONGO_URI` | **Yes** | MongoDB Atlas connection string |
| `PORT` | No (default `5001`) | Render injects this automatically |
| `JWT_SECRET` | **Yes in production** | Server refuses to start without it when `NODE_ENV=production` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | No | Seeds the first admin on boot if none exists (password 12+ chars); missing values warn and skip |
| `CORS_ORIGIN` | No (default `http://localhost:5173`) | Comma-separated credentialed origins — must list the deployed frontend origin exactly |
| `NODE_ENV` | No | Set `production` on Render (Secure cookies, trust proxy) |

### Frontend — `frontend/.env`

| Variable | Required | Notes |
|---|---|---|
| `VITE_API_URL` | **Yes** | Backend origin, no trailing slash (e.g. `https://…onrender.com`). Baked in at build time — changing it requires a rebuild |

## First admin

Two supported paths (public registration can **never** create an admin):

1. **Env seeding** — set `ADMIN_EMAIL` / `ADMIN_PASSWORD` on the backend host; on first boot, if no admin exists, the server creates one (see `backend/server.js`).
2. **Local bootstrap script** — stop the dev server, then run `node scripts/create-admin.js` in `backend/`. It prompts for the email and a hidden password (typed twice), refuses if the email or any admin already exists, and creates the admin through the `User` model so the password is bcrypt-hashed. `.env` is read but never modified.

## API summary

All routes under `/api`. Errors return `{ "message": "…" }` with proper status codes (400/401/403/404/409/429/500).

| Method & path | Auth | Description |
|---|---|---|
| `POST /auth/register` | public | Create a student account (auto-signed-in) |
| `POST /auth/login` | public | Sign in; sets the HttpOnly cookie |
| `POST /auth/logout` | any | Clear the auth cookie |
| `GET /auth/me` | signed-in | Current user |
| `GET /computers` | signed-in | List computers |
| `POST /computers` · `PUT /computers/:id` · `DELETE /computers/:id` | **admin** | Manage inventory |
| `POST /bookings` | signed-in | Book one hourly slot (validates + overlap check) |
| `GET /bookings/mine` | signed-in | Caller's own bookings |
| `GET /bookings/availability?computer=&date=` | signed-in | Taken slot starts for a computer + date |
| `DELETE /bookings/:id` | owner / admin | Soft-cancel a booking (frees the slot) |
| `GET /bookings` | **admin** | All bookings (analytics) |
| `POST /issues` | signed-in | Report an issue |
| `GET /issues` · `PATCH /issues/:id` | **admin** | List issues · set status (`reported`/`in-progress`/`resolved`) |
| `GET /health` | public | Health check |

Passwords must be at least 12 characters.

## Screenshots

Captured from the running app (dashboard, booking flow and admin views):

|  |  |
|---|---|
| ![Dashboard overview](docs/screenshots/Screenshot%202026-12-14%20at%207.32.28%E2%80%AFPM.png) | ![Dashboard](docs/screenshots/Screenshot%202026-12-14%20at%207.33.23%E2%80%AFPM.png) |
| ![Dashboard view](docs/screenshots/Screenshot%202026-12-14%20at%207.33.39%E2%80%AFPM.png) | ![Bookings](docs/screenshots/Screenshot%202026-12-14%20at%207.34.12%E2%80%AFPM.png) |
| ![Admin view](docs/screenshots/Screenshot%202026-12-14%20at%207.34.22%E2%80%AFPM.png) | ![Admin analytics](docs/screenshots/Screenshot%202026-12-14%20at%207.34.34%E2%80%AFPM.png) |

## Testing

```bash
cd backend && npm test        # 40 integration tests: auth + create-admin + bookings + issues
cd frontend && npm run lint   # oxlint — must be clean
cd frontend && npm run build  # production build
```

Backend suites boot the real Express app on an ephemeral port against the configured MongoDB, use uniquely-tagged fixtures, and tear down only their own artifacts. The create-admin happy-path tests skip by design once a real admin exists.

## Deployment

One GitHub repo, two services — see **[DEPLOYMENT.md](./DEPLOYMENT.md)** for the exact Atlas → Render → Vercel steps, environment-variable setup, and post-deploy checks.

- **Backend → Render**: root directory `backend/`, build `npm install`, start `npm start`, health check `/api/health`.
- **Frontend → Vercel**: root directory `frontend/`; set `VITE_API_URL` to the Render URL, then redeploy.
- Both must be HTTPS for the cross-site HttpOnly cookie to work.
  

## Screenshots and Demo

The following screenshots demonstrate the main LabPulse workflows:

- Login and Registration
- Admin Dashboard and Analytics
- Student Dashboard
- Computer Inventory
- Booking Calendar and Hourly Slot Selection
- My Bookings and Issue Reporting

Screenshots will be maintained in the `docs/screenshots/` directory.

## AI Development Experience – Code0

Code0 (CodeZero) was used as an AI development assistant throughout LabPulse development for planning, implementation, debugging, and testing.

### Key Tasks Completed Using Code0

1. **Authentication and Admin Setup:** Implemented student registration, secure login, JWT authentication, role-based access, and a one-time admin creation script.

2. **Booking System:** Developed student booking functionality with hourly slots, availability validation, cancellation, and double-booking prevention.

3. **Frontend UI Redesign:** Improved the React application with responsive dashboards, laboratory imagery, inventory cards, and an interactive booking interface.

4. **Admin Analytics and Issue Management:** Implemented dashboard statistics, booking trends, and issue reporting and status management.

5. **Testing and Deployment:** Used Code0 to prepare backend integration tests, resolve issues, verify frontend lint/build, and prepare the application for Render and Vercel deployment.

AI-assisted changes were reviewed and verified through testing during development.
