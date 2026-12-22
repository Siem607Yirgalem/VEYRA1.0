# Veyra — Conversations, beautifully connected.

Veyra is a complete, production-ready messaging web application: real-time direct and group chat, file and media sharing, voice and video calls, friend and invitation flows, rich notifications, and a full staff console — wrapped in a polished, original interface with light and dark themes.

It is a single repository with a React + TypeScript front end and a Node.js + Socket.IO + PostgreSQL back end, wired together so that `npm run dev` gives you a working product in under a minute and `npm run build && npm start` gives you a single deployable server.

---

## Table of contents

1. [Feature highlights](#feature-highlights)
2. [Tech stack](#tech-stack)
3. [Architecture](#architecture)
4. [Project structure](#project-structure)
5. [Quick start](#quick-start)
6. [Demo accounts](#demo-accounts)
7. [Environment reference](#environment-reference)
8. [Scripts](#scripts)
9. [API and real-time events](#api-and-real-time-events)
10. [Testing](#testing)
11. [Production build and deployment](#production-build-and-deployment)
12. [Docker Compose](#docker-compose)
13. [Security notes](#security-notes)
14. [Troubleshooting](#troubleshooting)

---

## Feature highlights

### Accounts and sessions
- Email + password registration with unique usernames and email addresses, Zod-validated on every field.
- Email verification links, password reset links, and resend flows. In development without SMTP, emails are written to `server/data/mail-outbox` and links are also returned by the API (`devVerificationUrl`, `devResetUrl`, `devUrl`).
- Opaque session tokens (only a SHA-256 hash is stored), `httpOnly` + `SameSite=Lax` cookies, per-session CSRF tokens, session list with individual revoke and "sign out everywhere".
- Brute-force protection: failed logins are recorded per email and per IP; after 5 failures for an email or 25 for an IP within 15 minutes the login endpoint answers `429 TOO_MANY_ATTEMPTS`.
- Profile management: display name, username, bio, avatar upload, live online status and last seen (respecting privacy settings), last-seen and profile-photo visibility, who-can-message policy, read receipts, notification preferences.
- Account deactivation from Settings, plus staff-driven suspension and deactivation.

### Contacts and invitations
- Search people by username, email, or name (blocked users are hidden in both directions).
- Friend requests: send, accept, reject, cancel, auto-accept when the other side already has a pending request to you.
- Suggested people (mutual contacts and recent conversations) and recently contacted list.
- Block / unblock with clear messaging errors (`YOU_BLOCKED_USER`, `BLOCKED`) and automatic hiding from search and suggestions.
- Personal invitation links (registration invites and group invites) with use limits, expiry, revoke, preview page at `/invite/:code`, and auto-connect on signup.
- Report users and messages from the UI; reports flow straight to the staff console.

### Messaging
- Real-time direct and group conversations over Socket.IO with optimistic sending, `clientMessageId` de-duplication, and automatic reconnect/resync.
- Message features: replies, forwards, edits (with "edited" marker), delete for everyone (tombstone), copy, pin/unpin, reactions, emoji picker, message search within a conversation, and pinned-message list.
- Delivery state: sent, delivered, and read ticks driven by per-recipient receipts; read receipts respect each user's privacy setting.
- Typing indicators, unread counters, per-conversation pin and mute preferences, and read markers synced across devices.
- Group chats: create groups, name/description/avatar, add and remove members, promote/demote admins, owner protection, invite links, per-group permissions (`onlyAdminsCanEdit`, `onlyAdminsCanAddMembers`), leave group, system messages, and configurable group-call support.
- Mentions (`@username`) in groups produce dedicated mention notifications.

### Files and media
- Drag-and-drop, paste, and picker uploads for images (`jpg, jpeg, png, gif, webp`), videos (`mp4, mov, webm`), audio (`mp3, wav, ogg, m4a, aac, flac, opus`), documents (`pdf, doc, docx, xls, xlsx, ppt, pptx, txt, csv`), archives (`zip, rar, 7z, tar, gz`).
- Server-side validation by extension **and** magic bytes, image decoding with `sharp` to build WebP thumbnails, dimension detection, and optional ClamAV malware scanning (`scanStatus`: `PENDING`, `CLEAN`, `SKIPPED`, `INFECTED`, `FAILED`).
- Per-file and per-request limits (`MAX_UPLOAD_MB`, `MAX_TOTAL_UPLOAD_MB`, `UPLOAD_MAX_FILES`) with a platform-wide cap that staff can tune.
- Inline image/video/audio previews, document cards with name, size, and type, upload and download progress, and private downloads served through `/api/files/:id` with membership and authorization checks.
- Storage abstraction: local disk for development, or any S3-compatible bucket (AWS S3, Cloudflare R2, Supabase Storage, MinIO) via `STORAGE_DRIVER=s3`.
- Orphaned attachment cleanup runs at startup and every 6 hours.

### Calls (WebRTC)
- One-to-one voice and video calls plus group calls, with a dedicated call overlay, incoming-call ringing, accept/decline/cancel, participant tiles, mute and camera controls, and a 35-second ring timeout.
- Signaling over authenticated Socket.IO rooms (`call:start/accept/decline/cancel/leave`, `webrtc:offer/answer/ice`, `call:peer-joined/peer-left/ended/invite-expired`).
- Call history persisted and shown on the Calls page (missed, ended, duration, direction).
- ICE servers come from `/api/config`: Google STUN by default, plus your TURN server when `TURN_URL` is configured.

### Notifications
- In-app notification centre with unread badge, mark-as-read, and mark-all-read.
- Notification types for messages, mentions, friend requests, group invites, missed calls, and report updates.
- Optional browser notifications and Web Push (VAPID keys via `npm run generate:vapid`), a service worker (`client/public/sw.js`), and notification sounds — each controllable in Settings.
- Server-side notification preferences per category.

### Staff console (`/app/admin`)
- Role-based access: `USER`, `MODERATOR`, `ADMIN`. Moderators get read-only settings and user actions; admins get everything. Self-suspend, self-deactivation, self-role-change, and removing the last admin are blocked.
- **Overview**: member, message, conversation, call, report, request, and storage stats, a 7-day activity chart, and a system-health panel (database latency, memory, sockets, storage driver, mail mode, Web Push, Redis adapter, malware scanning, runtime).
- **Users**: search, role/status filters, pagination, and actions — suspend, deactivate, activate, verify email, change role, force logout — with optional reasons and live updates.
- **Reports**: open/resolved/dismissed queues with reporter, target, and message context; resolve or dismiss with a note that notifies the reporter, or reopen.
- **Storage**: totals, usage by category, top storage owners, and recent uploads.
- **Security events**: filterable audit log with severity, actor, IP, user agent, and metadata.
- **Settings**: registration on/off, maintenance mode and message, upload cap, group creation, and group calls. Changes take effect immediately for all connected clients.

### Interface
- Original design system built on Tailwind with CSS-variable theme tokens: indigo → violet → coral brand gradient, Inter Variable for UI text and Plus Jakarta Sans Variable for display type.
- Three-pane desktop layout (sidebar, chat, conversation info panel) that collapses into a mobile-first flow with safe-area support.
- Light and dark themes that persist across sessions, plus accent-aware chat wallpapers, message bubble animations, typing dots, skeleton loaders, thoughtful empty states, toasts, and accessible focus states.
- Installable PWA manifest and icons, keyboard-friendly menus, and responsive layouts down to small phones.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Front end | React 18, TypeScript (strict), Vite 6, Tailwind CSS 3.4, Zustand 5, React Router 6, Socket.IO client, lucide-react, Fontsource variable fonts |
| Back end | Node.js 22, Express 4, TypeScript (CommonJS), Socket.IO 4, Zod, helmet, express-rate-limit, multer, sharp, nodemailer, web-push, @aws-sdk/client-s3 |
| Database | PostgreSQL 16 with Prisma 6 (typed client, SQL migrations) |
| Auth | Opaque server-side sessions, bcrypt password hashing, per-session CSRF tokens, origin checks |
| Realtime | Socket.IO with authenticated cookie handshake, per-user/per-session/per-conversation rooms, optional Redis adapter for horizontal scaling |
| Calls | Browser WebRTC with Socket.IO signaling; STUN by default, TURN configurable |
| Docs | OpenAPI 3.0.3 (`docs/openapi.yaml`) served as Swagger UI at `/api/docs` |
| Tests | Vitest + Supertest + real Socket.IO clients against an isolated PostgreSQL schema |
| Local database | Embedded PostgreSQL 16 via `embedded-postgres` (no Docker or system PostgreSQL required for development) |

---

## Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│  React SPA (Vite build → dist/client)                           │
│  ├─ Zustand store (session, conversations, messages, calls)     │
│  ├─ REST client (lib/api.ts) with CSRF header                   │
│  ├─ Socket.IO client + bridge (lib/socketClient.ts, bridge)     │
│  ├─ Call manager (WebRTC peer connections, media controls)      │
│  └─ Service worker (Web Push, notification clicks)              │
└───────────────┬─────────────────────────────┬───────────────────┘
                │ HTTPS: /api/*               │ WSS: /socket.io
┌───────────────▼─────────────────────────────▼───────────────────┐
│  Node.js server (Express + Socket.IO, dist/server)              │
│  ├─ routes/   auth, users, contacts, invitations, conversations,│
│  │            messages, groups, uploads, files, notifications,  │
│  │            push, calls, reports, admin                       │
│  ├─ lib/      auth, messages, files, storage, mail, realtime,   │
│  │            notifications, settings, security, rate limiting  │
│  ├─ socket/   presence, typing, call signaling, WebRTC relay    │
│  └─ app.ts    helmet CSP, CORS/origin checks, SPA fallback,     │
│               maintenance mode, /api/docs, /api/health          │
└───────┬──────────────────┬──────────────────┬───────────────────┘
        │ Prisma           │ Storage driver   │ Side services
┌───────▼────────┐ ┌───────▼─────────┐ ┌──────▼──────────────────┐
│ PostgreSQL 16  │ │ local disk or   │ │ SMTP, Web Push (VAPID), │
│ (embedded in   │ │ S3-compatible   │ │ Redis adapter, ClamAV,  │
│  dev, managed  │ │ object storage  │ │ TURN for WebRTC         │
│  in prod)      │ └─────────────────┘ └─────────────────────────┘
```

Key request flows:

- **Authentication** — `POST /api/auth/login` verifies the password, creates a `Session` row with a random token (stored hashed), and sets the `veyra_session` cookie. Every mutating request must echo the session's CSRF token in `X-CSRF-Token` and come from an allowed origin.
- **Sending a message** — the REST endpoint validates membership, blocking rules, and attachments in a transaction, emits `message:new` to the conversation room and per-user rooms, updates unread counts and notifications, and returns the serialized message. The sender reconciles the optimistic bubble by `clientMessageId`.
- **File access** — uploads are stored under opaque keys and linked to a `FileAsset`. Downloads always go through `/api/files/:id`, which checks the caller's membership in the conversation that references the asset before streaming from disk or S3.
- **Calls** — the caller emits `call:start`; the server creates a `Call` row, rings participants via `call:incoming`, and relays SDP/ICE through the conversation room. Participants join and leave via `call:accept` / `call:leave`; the server closes the call on timeout or when everyone has left.

---

## Project structure

```
.
├─ client/                     React front end
│  ├─ index.html
│  ├─ public/                  favicon, manifest, service worker
│  ├─ src/
│  │  ├─ components/           AppShell, chat window, composer, message list/bubble,
│  │  │                        call overlay, notifications, modals, report dialog, UI kit
│  │  ├─ lib/                  api client, socket client + bridge, call manager, notifications, utils
│  │  ├─ pages/                Landing, auth pages, Chats, Contacts, Calls, Invitations,
│  │  │                        Invite, Settings, Admin, NotFound
│  │  ├─ store/useAppStore.ts  Zustand store
│  │  ├─ App.tsx, main.tsx, types.ts, index.css
│  │  └─ ...
│  └─ tsconfig.json
├─ server/
│  ├─ prisma/
│  │  ├─ schema.prisma         full data model
│  │  ├─ migrations/           SQL migrations (init + report/message relation)
│  │  └─ seed.ts               demo workspace seeder
│  └─ src/
│     ├─ app.ts                Express app, security headers, routes, SPA fallback
│     ├─ config.ts             environment configuration
│     ├─ index.ts              bootstrap, local DB, graceful shutdown, cleanup jobs
│     ├─ lib/                  auth, messages, files, storage, mail, realtime, notifications,
│     │                        settings, security events, rate limiting, serializers, local DB
│     ├─ routes/               REST endpoints (see API docs)
│     ├─ socket/index.ts       Socket.IO server and event handlers
│     └─ types/express.d.ts
├─ docs/openapi.yaml           OpenAPI 3.0.3 specification
├─ scripts/
│  ├─ local-db.ts              runs the embedded PostgreSQL for development
│  └─ generate-vapid.ts        generates Web Push keys (optionally writes them to .env)
├─ tests/                      Vitest integration suites and helpers
├─ Dockerfile, docker-compose.yml, .dockerignore
├─ .env.example                environment template
├─ vite.config.mts, vitest.config.ts, tailwind.config.js, postcss.config.js
└─ package.json
```

---

## Quick start

### Prerequisites
- Node.js **22** or newer (Node 20 may work but is not the target), npm 10+.
- No external PostgreSQL is required for development: Veyra ships an embedded PostgreSQL 16 that runs on port `55432` and stores its data in `.local/postgres`.
- Optional: Docker (for the container workflow), an SMTP server, Redis, ClamAV, or a TURN server — all are opt-in.

### Steps

```bash
# 1. Install dependencies
npm install

# 2. Create your environment file
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env

# 3. Terminal A — start the embedded PostgreSQL (keep it running)
npm run db:local

# 4. Terminal B — generate the Prisma client, apply migrations, seed demo data
npm run db:setup

# 5. Terminal B — start the API (:4000) and Vite dev server (:5173) together
npm run dev
```

Open **http://localhost:5173**. The Vite dev server proxies `/api` and `/socket.io` to `http://127.0.0.1:4000`.

Subsequent runs only need `npm run db:local` (if it is not already running) and `npm run dev`. If the embedded database is already listening on `55432`, the API reuses it automatically.

> First run of `npm run db:local` initialises the PostgreSQL cluster in `.local/postgres` and creates the `veyra` database; this can take a few seconds. Everything under `.local/` is git-ignored.

### Trying the product quickly
1. Sign in as **Maya** (demo user) to see seeded conversations, a group, unread counts, pinned messages, reactions, an image attachment, and call history.
2. Open a second browser profile or incognito window and sign in as **Jordan** to watch typing indicators, delivery/read ticks, reactions, and calls in real time.
3. Sign in as the **admin** to open **Admin** in the sidebar and review reports, storage, security events, and platform settings.

---

## Demo accounts

`npm run db:seed` creates the demo workspace. The defaults live in `.env.example` (and `server/src/config.ts`); change them in `.env` **before** seeding any environment you care about, and never reuse them in production.

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Admin | `admin@veyra.local` | `VeyraAdmin!2026` | Name "Avery Stone", username `admin`, staff console access |
| Demo user | `maya@veyra.local` | `VeyraDemo!2026` | Username `maya`; owns the demo conversations and groups |
| Demo user | `jordan@veyra.local` | `VeyraDemo!2026` | Username `jordan` |
| Demo user | `sofia@veyra.local` | `VeyraDemo!2026` | Username `sofia` |
| Demo user | `liam@veyra.local` | `VeyraDemo!2026` | Username `liam` |
| Demo user | `priya@veyra.local` | `VeyraDemo!2026` | Username `priya` |
| Demo user | `noah@veyra.local` | `VeyraDemo!2026` | Username `noah`; has a pending friend request to Priya |

- Demo registration invite code: **`WELCOME2VEYRA`** (also available from Maya's Invitations page).
- The seed is idempotent: re-running it refreshes profiles and demo content without duplicating users, conversations, or messages. It does **not** overwrite existing passwords.
- Demo accounts are pre-verified. New self-registered accounts can use the app immediately; a verification banner and resend link appear until they confirm their email.

In development (`NODE_ENV` not `production` or `test`), `GET /api/config` returns `demoMode: true` with these accounts so the login screen can offer one-click demo sign-in. Production builds hide them.

---

## Environment reference

All variables are read once at startup in `server/src/config.ts`. Copy `.env.example` to `.env` and adjust.

### Core
| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test`, or `production`. `npm start` forces `production`. |
| `PORT` | `4000` | HTTP port for the API and, in production, the SPA. |
| `APP_URL` | dev `http://localhost:5173`, prod `http://localhost:4000` | Public URL of the app; used for email links and origin checks. Set this to your HTTPS domain in production. |
| `CLIENT_URL` | same as `APP_URL` | Additional front-end origin allowed by CORS/origin checks. |

### Database
| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | — | PostgreSQL connection string, e.g. `postgresql://user:pass@host:5432/veyra?schema=public`. Required. |
| `LOCAL_DB` | `false` (`true` in `.env.example`) | When `true`, the server starts (or reuses) the embedded PostgreSQL on `LOCAL_PG_PORT`. Never enable in production. |
| `LOCAL_PG_PORT` | `55432` | Port for the embedded PostgreSQL. |

### Sessions and security
| Variable | Default | Description |
| --- | --- | --- |
| `SESSION_COOKIE_NAME` | `veyra_session` | Name of the session cookie. |
| `SESSION_TTL_DAYS` | `30` | Session lifetime in days. |
| `TRUST_PROXY` | `0` | Express `trust proxy` setting. Set to `1` behind one reverse proxy / load balancer so client IPs and rate limits are accurate. |
| `COOKIE_SECURE` | `true` in production | Forces the `Secure` cookie flag. Only set `false` for plain-HTTP testing on localhost/LAN. |
| `MAX_UPLOAD_MB` | `50` | Default per-file upload limit and the ceiling for the platform setting; staff can tune the active limit in Admin → Settings up to this value. |
| `MAX_TOTAL_UPLOAD_MB` | `100` | Maximum combined size of a single multi-file upload. |
| `UPLOAD_MAX_FILES` | `10` | Maximum number of files in one message. |

### Storage
| Variable | Default | Description |
| --- | --- | --- |
| `STORAGE_DRIVER` | `local` | `local` or `s3`. |
| `STORAGE_LOCAL_DIR` | `./server/storage` | Directory for local uploads (relative to the working directory). Mount a persistent volume here in containers. |
| `S3_ENDPOINT` | — | Custom endpoint for R2, Supabase Storage, MinIO, etc. Leave empty for AWS S3. |
| `S3_REGION` | `auto` | Bucket region (`auto` works for R2; use the real region for AWS). |
| `S3_BUCKET` | — | Bucket name (required when `STORAGE_DRIVER=s3`). Keep the bucket private; Veyra streams files through `/api/files/:id`. |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | — | Credentials with read/write access to the bucket. Prefer instance roles or environment injection from your secret manager. |
| `S3_FORCE_PATH_STYLE` | `false` | Set `true` for MinIO and some S3-compatible providers. |
| `CLOUDINARY_*` | — | Reserved optional keys; not required for any feature. |

### Email
| Variable | Default | Description |
| --- | --- | --- |
| `SMTP_HOST` | — | SMTP hostname. When empty in development, mail is written to `server/data/mail-outbox` and links are returned in API responses. In production, configure SMTP so verification and reset links are delivered. |
| `SMTP_PORT` | `587` | SMTP port. |
| `SMTP_SECURE` | `false` | `true` for implicit TLS (typically port 465). |
| `SMTP_USER` / `SMTP_PASS` | — | SMTP credentials. |
| `SMTP_FROM` | `Veyra <no-reply@veyra.local>` | From header. |

### Web Push
| Variable | Default | Description |
| --- | --- | --- |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | — | Generate with `npm run generate:vapid` (add `-- --write` to update `.env`). Without keys, Web Push is disabled and the UI falls back to in-app notifications. |
| `VAPID_SUBJECT` | `mailto:admin@veyra.local` | Contact URI sent with push messages. |

### Optional infrastructure
| Variable | Default | Description |
| --- | --- | --- |
| `REDIS_URL` | — | Enables the Socket.IO Redis adapter so multiple app instances share rooms and broadcasts. |
| `CLAMAV_HOST` / `CLAMAV_PORT` | — / `3310` | ClamAV daemon for INSTREAM malware scanning of uploads. When unset, uploads are marked `scanStatus=SKIPPED`. |
| `TURN_URL` / `TURN_USERNAME` / `TURN_CREDENTIAL` | — | TURN relay added to the ICE server list returned by `/api/config`. Strongly recommended for production calls across restrictive networks. |

### Seed accounts
| Variable | Default | Description |
| --- | --- | --- |
| `SEED_ADMIN_EMAIL` | `admin@veyra.local` | Admin email created by `npm run db:seed`. |
| `SEED_ADMIN_PASSWORD` | `VeyraAdmin!2026` | Admin password (change before seeding anything you care about). |
| `SEED_DEMO_PASSWORD` | `VeyraDemo!2026` | Password for the six demo users. |

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the API (`tsx watch`) and the Vite dev server together. |
| `npm run dev:server` / `npm run dev:client` | Run either half on its own. |
| `npm run db:local` | Starts the embedded PostgreSQL on `LOCAL_PG_PORT` and keeps it in the foreground. |
| `npm run db:setup` | `db:generate` + `db:deploy` + `db:seed` — prepares a fresh development database. |
| `npm run db:generate` | Generates the Prisma client. |
| `npm run db:migrate` | Creates/applies a development migration (`prisma migrate dev`). |
| `npm run db:deploy` | Applies committed migrations (`prisma migrate deploy`) — use in production. |
| `npm run db:seed` | Seeds the demo workspace (idempotent). |
| `npm run db:studio` | Opens Prisma Studio. |
| `npm run build` | Generates the Prisma client, builds the SPA to `dist/client`, and compiles the server to `dist/server`. |
| `npm start` | Runs the production server (`NODE_ENV=production node dist/server/index.js`) which serves both the API and the built SPA on `PORT`. |
| `npm run generate:vapid` | Prints a fresh VAPID key pair; `npm run generate:vapid -- --write` writes it into `.env`. |
| `npm test` / `npm run test:watch` | Runs the integration suite with Vitest. |

---

## API and real-time events

- **Interactive reference:** start the server and open **http://localhost:4000/api/docs** (Swagger UI, powered by `docs/openapi.yaml`). Every route documents its request schema, response shape, and error codes; cookie auth and the `X-CSRF-Token` header are described there.
- **Machine-readable spec:** `docs/openapi.yaml` (OpenAPI 3.0.3, 86 operations across 74 paths).

### Conventions
- JSON everywhere except file uploads (`multipart/form-data`) and downloads.
- Errors use a consistent envelope: `{ "error": { "code": "MACHINE_CODE", "message": "Human readable text", "details"?: ... } }`.
- Authentication is the `veyra_session` cookie. Mutating requests (`POST`, `PATCH`, `PUT`, `DELETE`) must send the session's CSRF token in the `X-CSRF-Token` header (returned by `GET /api/auth/me` and login/register responses) and must pass the origin check.
- Health check: `GET /api/health` → `{ status, database, uptimeSeconds, timestamp }`.
- Public bootstrap config: `GET /api/config` → upload limits, allowed extensions, push key, ICE servers, feature flags, maintenance state, and (dev only) demo accounts.

### Endpoint groups
`/api/auth` · `/api/users` · `/api/contacts` · `/api/invitations` · `/api/conversations` · `/api/messages` · `/api/groups` · `/api/uploads` · `/api/files` · `/api/notifications` · `/api/push` · `/api/calls` · `/api/reports` · `/api/admin`

### Socket.IO
Connect to the same origin (`/socket.io`) with credentials; the server authenticates the session cookie during the handshake and rejects anonymous or expired sessions. Events are scoped to per-user, per-session, per-conversation, and staff rooms.

| Direction | Events |
| --- | --- |
| Server → client | `message:new`, `message:updated`, `message:deleted`, `message:receipts`, `message:reactions`, `conversation:new`, `conversation:read`, `conversation:settings`, `conversation:removed`, `typing:update`, `presence:update`, `user:updated`, `notification:new`, `notifications:read`, `friend:request`, `friend:request:update`, `contacts:update`, `block:update`, `group:updated`, `auth:refresh`, `call:incoming`, `call:peer-joined`, `call:peer-left`, `call:participant-declined`, `call:ended`, `call:invite-expired`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice`, `admin:refresh` |
| Client → server | `typing:start`, `typing:stop`, `call:start`, `call:accept`, `call:decline`, `call:cancel`, `call:leave`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice` |

Typing events are ephemeral: the sender emits `typing:start` / `typing:stop`, and the server fans out `typing:update` to the other conversation members. Call and WebRTC events are acknowledged where a direct result is needed (`call:start` returns `{ ok, callId }`, `call:accept` returns the current peer list).

---

## Testing

```bash
npm test
```

The suite is an end-to-end integration test of the real Express app, real Prisma client, and real Socket.IO server:

- **40 tests across 3 files** (`tests/auth.test.ts`, `tests/messaging.test.ts`, `tests/admin.test.ts`).
- `tests/global-setup.ts` starts (or reuses) the embedded PostgreSQL on port `55432`, resets the dedicated **`veyra_test`** schema with `prisma migrate reset --force`, and clears `.local/test-storage`. Your development data in the `public` schema is never touched.
- `tests/helpers.ts` provides a CSRF-aware `Session` wrapper around Supertest agents plus user/contact factories.
- Environment overrides (test mode, test database URL, local test storage, 25 MB upload cap, no SMTP/Redis/ClamAV/VAPID) live in `vitest.config.ts`.
- To run against a different PostgreSQL instance, set `TEST_DATABASE_URL` before running `npm test`.

Coverage highlights: registration/verification/reset, CSRF and origin enforcement, login throttling, session revoke and password change, contacts and requests, direct conversation rules, full message lifecycle (dedupe, replies, edits, reactions, pins, search, forward, delete), upload validation (magic bytes, unsupported types, fake PDFs), private file access, group permissions and invite links, blocking, reports, Socket.IO typing/read/call signaling, and the admin/moderation surface including RBAC and maintenance mode.

---

## Production build and deployment

### 1. Build locally

```bash
npm run build
```

This runs `prisma generate`, builds the SPA into `dist/client`, and compiles the server into `dist/server`. `npm start` serves the API, Socket.IO, `/api/docs`, and the SPA (with history fallback) from a single process on `PORT`.

Smoke test locally:

```bash
NODE_ENV=production DATABASE_URL=postgresql://… LOCAL_DB=false npm start
# GET http://localhost:4000/api/health
# GET http://localhost:4000/            → SPA
# GET http://localhost:4000/api/docs    → Swagger UI
```

### 2. Checklist for a real deployment

1. **Database** — provision PostgreSQL 14+ (16 recommended) and set `DATABASE_URL`. Run `npm run db:deploy` (or `npx prisma migrate deploy --schema server/prisma/schema.prisma`) as part of every release before starting the new version.
2. **Environment** — set `NODE_ENV=production`, `APP_URL=https://your.domain`, `LOCAL_DB=false`, `TRUST_PROXY=1` (behind one proxy), and `COOKIE_SECURE=true` (the default in production). Do not seed demo accounts in production.
3. **Storage** — set `STORAGE_DRIVER=s3` with a private bucket and credentials (or mount a persistent volume at `STORAGE_LOCAL_DIR` for single-node deployments). Files are only ever served through authenticated `/api/files/:id` routes, so the bucket must stay private.
4. **Email** — configure `SMTP_*` so verification, password reset, and invitation emails are delivered.
5. **Push** — run `npm run generate:vapid -- --write` (or set the keys from your secret manager) and set `VAPID_SUBJECT` to a real `mailto:` or URL.
6. **Calls** — configure `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` for reliable voice/video across NATs and mobile networks. WebRTC requires HTTPS in browsers (localhost is exempt).
7. **Scaling** — set `REDIS_URL` and run multiple instances behind a load balancer with sticky sessions (or WebSocket support) so Socket.IO clients can reach any node. Uploads must use S3 in multi-node setups.
8. **Malware scanning** — point `CLAMAV_HOST`/`CLAMAV_PORT` at a ClamAV daemon; uploads are scanned before they become downloadable.
9. **Reverse proxy / TLS** — terminate HTTPS at nginx, Caddy, or your cloud load balancer and forward both `/api` and `/socket.io` (with WebSocket upgrade) to the app on `PORT`. `helmet` already sends a strict CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, and a `frame-ancestors 'none'` policy; `/api/docs` is served with its own relaxed CSP because Swagger UI needs inline bootstrap code.
10. **Backups** — back up PostgreSQL and the storage bucket together; database rows reference file keys.

### Platform notes
- **Vercel + Render (split deployment)** — `vercel.json` builds the React SPA and proxies `/api/*` and `/socket.io/*` to the backend; `render.yaml` provisions the Express + Socket.IO service and a managed PostgreSQL. See **[docs/VERCEL-DEPLOYMENT.md](docs/VERCEL-DEPLOYMENT.md)** for the full step-by-step guide and WebSocket caveats.
- **Render / Railway / Fly.io / Azure App Service / ECS** — build with `npm run build`, start with `npm start`, attach a managed PostgreSQL, set the environment variables above, and route WebSockets to the service. A `PORT` environment variable is honoured.
- **Single VM** — install Node 22, PostgreSQL 16, and a process manager (systemd, pm2). Run migrations on deploy, keep `server/storage` on a persistent disk, and put nginx or Caddy in front for TLS.

### Example systemd unit

```ini
[Unit]
Description=Veyra messaging server
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/veyra
Environment=NODE_ENV=production
EnvironmentFile=/opt/veyra/.env
ExecStart=/usr/bin/node dist/server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

---

## Docker Compose

A multi-stage `Dockerfile` and `docker-compose.yml` are included for a one-command deployment with PostgreSQL.

```bash
# Optional: create a .env file next to docker-compose.yml to override defaults
#   APP_URL=https://chat.example.com
#   POSTGRES_PASSWORD=change-me
docker compose up --build -d
docker compose logs -f app
```

What happens:
- `db` runs PostgreSQL 16 with a named volume and a `pg_isready` health check.
- `migrate` (built from the `build` stage, which has the Prisma CLI) applies committed migrations once the database is healthy, then exits.
- `app` (the slim `runtime` stage) starts after migrations succeed, serves the SPA and API on port `4000`, and stores local uploads in the `storage` volume.

Optional demo data:

```bash
docker compose --profile seed run --rm seed
```

The seed service shares the storage volume with the app, so seeded demo images resolve correctly.

For production, set `APP_URL`, put TLS in front of port `4000` (or route through your platform's ingress), and switch `STORAGE_DRIVER=s3` if you run more than one app instance.

> Note: the Docker files follow the same build and runtime commands verified locally (`npm run build`, `npm start`, `prisma migrate deploy`), but they were authored in an environment without a Docker daemon and have not been executed as containers there.

---

## Security notes

- **Not end-to-end encrypted.** Messages are encrypted in transit (HTTPS/WSS) and files are stored privately, but the server can read message content in order to provide search, previews, moderation, and multi-device sync. Do not describe Veyra as E2E encrypted.
- **Passwords** are hashed with bcrypt (12 rounds; 10 in tests) and never returned by any endpoint.
- **Sessions** use 256-bit random tokens; only SHA-256 hashes are stored. Cookies are `httpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` in production. Resetting a password revokes existing sessions; changing a password keeps the current session and signs out the others.
- **CSRF** — every session carries its own CSRF token, required in `X-CSRF-Token` on all mutating API calls and compared in constant time. Requests with an `Origin` header that is not in the allow-list are rejected (`ORIGIN_NOT_ALLOWED`).
- **Input validation** — all request bodies, params, and query strings are validated with Zod schemas; Prisma parameterises every query, preventing SQL injection.
- **XSS** — React escapes all rendered content by default, no `dangerouslySetInnerHTML` is used for user content, and a strict Content-Security-Policy (`script-src 'self'`, no inline scripts on the app shell) is applied to the SPA.
- **Rate limiting** — general API limiter, stricter limiters on auth and upload endpoints, and login throttling with per-email and per-IP counters. All limiters are disabled only under `NODE_ENV=test`.
- **Uploads** — extension allow-list, magic-byte verification, MIME sniffing, image decode checks, size and count limits, random storage keys (original names are metadata only), `Content-Disposition` handling on downloads, and optional ClamAV scanning. Files are never served from a public bucket or static directory.
- **Authorization** — every conversation, message, file, group, call, and notification route checks membership and ownership; staff routes require `MODERATOR` or `ADMIN` through `requireRole`, and sensitive admin actions are written to the security-event log.
- **Blocking and reporting** — blocked users cannot search for, message, call, or send requests to each other; reports are stored with context and handled in the staff console.
- **Privacy controls** — last-seen and profile-photo visibility, who-can-message policy, read receipts, and per-category notification toggles.
- **Abuse and operations** — maintenance mode pauses member mutations with `503 MAINTENANCE` while staff can keep working; account suspension and deactivation revoke sessions immediately.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `npm run db:setup` cannot connect to `127.0.0.1:55432` | Start `npm run db:local` in another terminal first, or point `DATABASE_URL` at your own PostgreSQL and set `LOCAL_DB=false`. |
| `prisma generate` fails with `EPERM … query_engine-windows.dll.node` on Windows | A running server (dev API, Prisma Studio, or tests) is holding the Prisma engine DLL. Stop it, then re-run the build. |
| Port `55432` already in use | Another embedded PostgreSQL is running (the dev API or `db:local`). The app and tests reuse it automatically; otherwise change `LOCAL_PG_PORT` and `DATABASE_URL` together. |
| Port `4000` or `5173` in use | Stop the other process or change `PORT` (and the Vite proxy target in `vite.config.mts`). |
| Tests fail at setup | Make sure nothing else is resetting the `veyra_test` schema concurrently and that port `55432` is free or already running PostgreSQL. Override with `TEST_DATABASE_URL`. |
| No emails arrive in development | Expected when `SMTP_HOST` is empty: read `server/data/mail-outbox/*.json`, or use the `devVerificationUrl` / `devResetUrl` / `devUrl` fields in the API response. |
| Calls connect but there is no audio/video on some networks | Configure `TURN_URL` (and credentials). Calls need HTTPS (or localhost) for camera/microphone access. |
| Login returns `429 TOO_MANY_ATTEMPTS` after testing | Login throttling is working. Wait 15 minutes, or clear the `LoginAttempt` table in development. |
| Need a clean development database | `npx prisma migrate reset --schema server/prisma/schema.prisma` (drops and re-migrates the `public` schema), then `npm run db:seed`. |
| Build output looks stale in production | `npm run build` writes `dist/client` and `dist/server`; restart `npm start`. In development the Vite dev server serves the SPA instead. |

---

Built with care. Veyra — conversations, beautifully connected.
# veyra
Modern messaging application
