# Deploying Veyra to Vercel + Render

Veyra is a full-stack real-time app (React SPA + Express API + Socket.IO WebSockets + PostgreSQL + file uploads). Vercel's serverless runtime is a great fit for the **frontend**, but not for a long-lived Socket.IO server. This guide uses the recommended **split deployment**:

```
Browser  ──▶  https://veyra.vercel.app  (Vercel: static React SPA)
                    │
                    │ /api/* and /socket.io/*  (same-origin rewrites)
                    ▼
              https://veyra-api.onrender.com  (Render: Express + Socket.IO)
                    │
                    ├──▶ PostgreSQL (Render managed DB)
                    └──▶ S3 / Cloudflare R2 (file storage)
```

Because Vercel proxies `/api/*` and `/socket.io/*` to the backend under the **same browser origin**, session cookies stay `SameSite=Lax`, CSRF/origin checks work, and the client needs no code changes. Socket.IO connects with `transports: ['websocket', 'polling']`, so if a network blocks the WebSocket upgrade it gracefully falls back to HTTP long-polling.

> **Heads up on WebSockets through Vercel rewrites:** Vercel external rewrites reliably proxy HTTP (REST + Socket.IO polling). WebSocket upgrade proxying through external rewrites can be unreliable. If live realtime feels degraded on Vercel, the robust fix is to point the client directly at the Render origin (`VITE_API_URL`) with CORS + `SameSite=None` cookies, or move the backend to a host with native WebSocket support on a single origin (e.g. Fly.io / Railway with a custom domain). The REST API, auth, uploads, and polling transport work as-is today.

---

## 1. Deploy the backend on Render (do this first)

1. Push this repo to GitHub (`Siem607Yirgalem/veyra`).
2. In Render Dashboard → **New +** → **Blueprint** → connect the repo. Render detects `render.yaml`.
3. Name the blueprint `veyra`. Review the two resources:
   - `veyra-db` — managed PostgreSQL
   - `veyra-api` — Node Web Service (health check `/api/health`)
4. Fill in the `sync: false` environment variables. **Required for a working deployment:**
   - **S3-compatible storage** (Render's disk is ephemeral, so `STORAGE_DRIVER=s3`):
     - `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
     - `S3_ENDPOINT` (e.g. `https://<account>.r2.cloudflarestorage.com` for Cloudflare R2; omit for AWS S3)
     - `S3_REGION` (default `auto`; use `us-east-1` etc. for AWS)
     - Set `S3_FORCE_PATH_STYLE=true` if your provider requires path-style URLs.
   - **Seed credentials** (only used if you run `npm run db:seed`): `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD` — use strong unique values, never the dev defaults.
5. **Expand the free-instance caveat:** Render's free PostgreSQL expires after 30 days and free web services spin down after inactivity (first request after idle can take ~50s). Upgrade to paid plans for a always-on production app.
6. Deploy. The build runs `npm ci`, `prisma generate`, `tsc` (server), and `prisma migrate deploy` (creates all tables from `server/prisma/migrations`). Note the service URL, e.g. `https://veyra-api.onrender.com`.
7. **Initialize the database** (once, after first deploy):
   - Run `npm run db:seed` against the Render DB to create the admin account and demo data, or use the Admin console / registration flow on a fresh DB. To seed from your machine:
     ```bash
     DATABASE_URL="<Render external PostgreSQL connection string>" npm run db:seed
     ```
   - If registration is enabled, the first user can be promoted to ADMIN via Prisma/DB directly:
     ```sql
     UPDATE "User" SET role = 'ADMIN' WHERE email = 'you@example.com';
     ```

### Optional backend env vars

| Variable | Purpose |
| --- | --- |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Real email delivery (verification, password reset, invites). Without SMTP, dev links are written to `server/data/mail-outbox`, which isn't durable on Render — configure SMTP for production. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Browser Web Push. Generate with `npm run generate:vapid`. |
| `REDIS_URL` | Socket.IO Redis adapter for horizontal scaling (only needed with >1 backend instance). |
| `CLAMAV_HOST`, `CLAMAV_PORT` | Malware scanning of uploads. |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | TURN relay for WebRTC calls on restrictive networks. |
| `EXTRA_ALLOWED_ORIGINS` | Comma-separated extra frontend origins (e.g. Vercel preview URLs) allowed by CSRF/origin checks and Socket.IO CORS. |

---

## 2. Deploy the frontend on Vercel

1. **Point `vercel.json` at your Render URL.** Replace `https://veyra-api.onrender.com` in the two `rewrites[].destination` entries with your actual Render service URL (or your Render custom domain).
2. Import `Siem607Yirgalem/veyra` in Vercel Dashboard → **Add New… → Project**.
3. Vercel reads `vercel.json` automatically:
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build:client`
   - **Output Directory:** `dist/client`
   - **Root Directory:** `.` (repository root)
4. No frontend environment variables are required — the SPA calls same-origin `/api/*`, which Vercel proxies to Render.
5. Deploy. Open the Vercel URL; `/api/health` should return `{"status":"ok","database":true}` through the proxy.

### Custom domains

If you use custom domains, e.g. `chat.example.com` (Vercel) and `api.example.com` (Render):
- Set `APP_URL=https://api.example.com`, `CLIENT_URL=https://chat.example.com` on Render.
- Set `EXTRA_ALLOWED_ORIGINS=https://chat.example.com` (and any preview URLs) on Render.
- Keep the `vercel.json` rewrites pointing at `https://api.example.com`.

---

## 3. Verify

- `https://<your-vercel-app>/api/health` → `{"status":"ok","database":true}`
- `https://<your-vercel-app>/api/config` → app config JSON (no secrets)
- `https://<your-vercel-app>/api/docs` → Swagger UI (proxied to Render)
- Register / sign in, send a message, upload a file, check presence and typing indicators.
- File URLs look like `/api/files/<id>` — they resolve through the Vercel proxy to your S3 bucket.

---

## 4. Alternative: deploy as a single service (no Vercel)

If you'd rather avoid the split-proxy WebSocket caveat, deploy the whole app (Express + Socket.IO + SPA + `/api/docs`) to a single persistent Node host — Render Web Service, Fly.io, or Railway — with `npm run build && npm start`. See `README.md` → *Production build and deployment* and `Dockerfile` / `docker-compose.yml`. Vercel's only unique contribution here is the global CDN for the static SPA assets.
