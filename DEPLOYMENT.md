# Deploying LabPulse

LabPulse deploys as **one GitHub repo** with two services:

- **Backend → Render** (web service, root directory `backend/`)
- **Frontend → Vercel** (project, root directory `frontend/`)

Both must be HTTPS for the HttpOnly auth cookie to work cross-site. Follow the steps in order: Atlas → Render → Vercel → verify. **Do not push or deploy until you've reviewed the repo** (`git status` shows nothing secret staged — both `.env` files are git-ignored).

---

## 0. Prerequisites

- A GitHub account and this repo pushed to GitHub (branch `main`).
- A MongoDB Atlas cluster (free tier is fine).
- Render and Vercel accounts (free tiers are fine; note Render free web services spin down when idle, so the first request after idle can be slow).

## 1. MongoDB Atlas setup

1. In Atlas → **Database → Connect → Drivers**, copy the connection string. It looks like:
   `mongodb+srv://<username>:<password>@<cluster>.mongodb.net/<database>?retryWrites=true&w=majority`
2. **Network Access → Add IP Address → Allow Access from Anywhere (`0.0.0.0/0`)** — required because Render's egress IPs are dynamic. (If you later move to a paid instance with static IPs, restrict this.)
3. Use a strong database user password; keep the string private — it goes into Render's env vars only, never into Git.

## 2. Backend on Render

1. Render dashboard → **New + → Web Service** → connect the GitHub repo.
2. Settings:
   - **Root Directory:** `backend`
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. **Environment variables** (Settings → Environment):
   | Key | Value |
   |---|---|
   | `MONGO_URI` | your Atlas connection string from step 1 |
   | `JWT_SECRET` | a long random string (e.g. `openssl rand -hex 32`) — **required**, the server refuses to start without it in production |
   | `NODE_ENV` | `production` (enables Secure cookies + trust-proxy) |
   | `ADMIN_EMAIL` | admin email to seed on first boot |
   | `ADMIN_PASSWORD` | admin password, **12+ characters** (only used if no admin exists yet) |
   | `CORS_ORIGIN` | the Vercel URL from step 3, e.g. `https://labpulse.vercel.app` (add it now if known, else deploy backend first, then update) |
   - Do **not** set `PORT` — Render injects it.
4. Create the service and watch the first deploy log. You should see `MongoDB connected successfully!`, `Admin user created: …` (first boot only), and `LabPulse server running on port …`.
5. Open `https://<your-service>.onrender.com/api/health` — expect `{"success":true,"message":"LabPulse backend is running!"}`.
6. **After first boot:** remove `ADMIN_PASSWORD` (and optionally `ADMIN_EMAIL`) from Render env vars and redeploy — seeding only happens when no admin exists, and keeping a bootstrap password in env is unnecessary risk. The admin account itself stays in MongoDB.

## 3. Frontend on Vercel

1. Vercel dashboard → **Add New → Project** → import the same GitHub repo.
2. Settings:
   - **Root Directory:** `frontend`
   - **Framework Preset:** Vite (auto-detected; build `npm run build`, output `dist`)
3. **Environment variable:**
   | Key | Value |
   |---|---|
   | `VITE_API_URL` | `https://<your-render-service>.onrender.com` — exact backend origin, **no trailing slash**. This is baked into the JS at build time, so changing it requires a redeploy. |
4. Deploy. SPA routing for `/login`, `/register`, `/dashboard` is handled by `frontend/vercel.json` (catch-all rewrite to `index.html`) — no extra config needed.
5. Copy your Vercel production domain (e.g. `https://labpulse.vercel.app`) and make sure it is listed in Render's `CORS_ORIGIN` (step 2) — exact match, including scheme, no trailing slash. If you added it later, redeploy the backend service so the new env value applies.
6. If you use preview deployments, add each preview origin to `CORS_ORIGIN` comma-separated, or previews will fail CORS.

## 4. How auth flows across origins

- Login responses set a `labpulse_token` cookie with `HttpOnly; Secure; SameSite=None` (production), so the browser sends it to the Render domain on frontend fetch calls (`credentials: "include"`).
- Because the cookie is cross-site, **both sides must be HTTPS** and the frontend origin must be in the backend's `CORS_ORIGIN` allowlist with `Access-Control-Allow-Credentials`. This is already configured — your only job is setting the two env vars correctly.
- Sessions last 1 hour; an expired session returns the user to `/login` automatically.

## 5. Post-deploy smoke checklist

- [ ] `GET https://<render>/api/health` returns success.
- [ ] Vercel site loads; direct visit to `https://<vercel>/login` and `/dashboard` works (no 404 — SPA rewrite).
- [ ] Register a new student in the UI → lands on the dashboard showing the inventory (no 401/403 on load).
- [ ] Student view: no Add Computer button, no edit/delete/status controls; Report-issue (flag) works.
- [ ] Sign out, sign in as the seeded admin → Add Computer visible; create a computer, change its status, delete it.
- [ ] Browser devtools → Application → Cookies: `labpulse_token` present with `HttpOnly`, `Secure`, `SameSite=None`.
- [ ] Remove `ADMIN_PASSWORD` from Render env (step 2.6) and redeploy once.

## 6. Updating later

- Push to `main` → both Render and Vercel auto-deploy (if enabled in their dashboards).
- Rotate `JWT_SECRET` invalidates all sessions (users simply log in again).
- Rotate the Atlas DB password by updating `MONGO_URI` in Render env and redeploying.
- Behavioural note: Render free services sleep when idle and wake on first request (cold start can take ~30–60s).
