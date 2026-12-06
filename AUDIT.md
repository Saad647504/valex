# Valex — Audit

Scope: full repo read, `npm run build` / `tsc --noEmit` / `next lint` on both apps, and a live local run (Docker Postgres+Redis, the real production backend entrypoint, and the Next.js dev server) with scripted smoke tests (curl) exercising register/login, projects, tasks, notes, team invites, sessions, and notifications. Every finding below marked "confirmed live" was reproduced against a running server, not just read from source.

---

## 1. Services and environment variables

| Service | Where | Required env vars | Notes |
|---|---|---|---|
| PostgreSQL | `backend` (Prisma) | `DATABASE_URL` | Real schema, really used by every route. |
| Redis | `backend` (`ioredis`, `src/services/cacheservice.ts`) | `REDIS_URL` | **Only wired into `routes/analytics.ts`, which is dead code** (see §4). The server that actually runs (`src/ultra-minimal.js`) never touches Redis. |
| Backend API + WebSocket server | `backend` (Express + Socket.IO), entrypoint `src/ultra-minimal.js` | `PORT`, `JWT_SECRET`, `DATABASE_URL`, `CORS_ORIGIN` (declared, not actually read — see §3.6), `OPENAI_API_KEY`, `GITHUB_WEBHOOK_SECRET` (declared, unused) | Needs to be a long-running process — not deployable to serverless. |
| Frontend | `frontend` (Next.js 14, App Router, effectively a single-page app) | `NEXT_PUBLIC_API_BASE` (direct backend URL) or `API_PROXY_TARGET` (dev/same-origin proxy), `NEXT_PUBLIC_WS_URL` (optional, unused — see §3.2) | Only one real route (`/`); every "page" is client-side state inside `page.tsx`. |
| OpenAI | `backend` → `api.openai.com` via raw `fetch`, model `gpt-3.5-turbo` | `OPENAI_API_KEY` | Used for `/api/ai/chat` and `/api/ai/suggest-tasks`. |

**Your local `backend/.env` already contains a live-looking `OPENAI_API_KEY`.** It is correctly gitignored and was never committed (checked full git history — clean). Treat it as a real secret: don't paste it into chat, issues, or screenshots. You'll re-enter it directly into the host's dashboard in Phase 3.

---

## 2. Build / typecheck / lint results

- **Frontend `next build`: succeeds.** But `next.config.mjs` sets `typescript: { ignoreBuildErrors: true }` and `eslint: { ignoreDuringBuilds: true }` — the build is green only because real errors are being swallowed.
- **Frontend `tsc --noEmit`: 15 real type errors**, several of which are live bugs, not noise (detailed in §3).
- **Frontend `next lint`: ~90 warnings/errors** — mostly `no-explicit-any` and unused vars, plus a few `react-hooks/exhaustive-deps` that are relevant (stale closures in notification/colleague loaders).
- **Backend `tsc --noEmit` (on the `src/*.ts` controllers/routes/services): 0 errors** — but see §3.1, none of this code actually runs in production.
- **CI (`.github/workflows/ci.yml`)**: every check is suffixed with `|| true`, so typecheck/lint/build failures can never fail the pipeline. CI has been silently green regardless of code health.

---

## 3. Findings

### Critical

**3.1 — The deployed backend is not the backend you think it is.**
`backend/package.json` → `"main": "src/ultra-minimal.js"`, and `start`/`railway.json` both run `node src/ultra-minimal.js`. This is a single 2,519-line hand-rolled file with every route inlined. The entire `src/controllers/`, `src/routes/`, `src/services/`, `src/middleware/` tree (plus `server.ts`, `production-server.ts`, `fresh-server.ts`, `minimal-server.ts`, `nuclear-server.ts`) is **dead code that has never run in production.** This is why Redis, the "clean" route structure, and several documented behaviors (CORS env var, analytics caching) don't actually work — they live in files nothing imports.
*Reproduce:* `cat backend/package.json` / `backend/railway.json` → `ultra-minimal.js`. Confirmed live by running exactly that file.

**3.2 — "Real-time multi-user editing" does not exist in the running app.**
The Socket.IO server in `ultra-minimal.js` is real and does emit `task-created`/`task-moved`. The client hook `frontend/src/hooks/usesocket.ts` is real and correctly implemented. **But `useSocket()` is never called anywhere in the app** (`grep -rn "useSocket(" frontend/src` → zero matches). `KanbanBoard`, the only component that renders tasks, has no socket/emit/listener code at all. No `io()` connection is ever opened from the browser. There is no polling either. Two browser tabs will never see each other's changes without a manual page reload.
*Reproduce:* open the kanban board in two tabs, move a task in one, nothing updates in the other until you refresh.

**3.3 — `GET /api/projects` and `GET /api/projects/:id` leak bcrypt password hashes to the client.**
`ultra-minimal.js` fetches projects with `include: { owner: true, members: { include: { user: true } } }`. Prisma's `include: true` on a relation returns **every scalar column**, including `User.password`. The hashed password of the project owner and every member is sent in the JSON response to any authenticated user who can see the project.
*Reproduce (confirmed live):*
```
curl .../api/projects -H "Authorization: Bearer <token>"
→ projects[0].owner.password = "$2b$10$3dtzp23zUmdOJPLYwriJoOyhj9CU1hNnGUYBEZWEOef.PjokwQ5je"
```

**3.4 — Inconsistent JWT secret fallback: a hardcoded secret in source, and a guaranteed outage if `JWT_SECRET` is ever unset.**
`/api/auth/login`, `/api/auth/register`, `/api/auth/me`, and `/api/users/me` sign/verify with `process.env.JWT_SECRET || 'fallback-secret'`. Every other protected route (`/api/projects`, `/api/tasks`, `/api/notes`, …) verifies with `process.env.JWT_SECRET` and **no fallback**. Two problems: (a) `'fallback-secret'` is a hardcoded string in the repo — if `JWT_SECRET` is ever unset in a deployment, anyone can forge valid login tokens; (b) if `JWT_SECRET` is unset, users can log in and see their own profile, but every other feature (projects, tasks, notes) 500s, because `jwt.verify(token, undefined)` throws. This is exactly the failure mode that likely bit the original Railway deploy.

**3.5 — Session restore on page refresh is broken by a double `/api` prefix.**
`frontend/src/contexts/authcontext.tsx` builds `${API_BASE}/api/auth/me`, where `API_BASE` already defaults to `/api` when `NEXT_PUBLIC_API_BASE` isn't set. That produces `/api/api/auth/me`, which doesn't exist. This is exactly the config used by the documented "proxy" deployment mode (no hardcoded backend URL) and local dev.
*Reproduce (confirmed live):* `curl /api/api/auth/me` → `404`; `curl /api/auth/me` → `200`. Effect: log in, refresh the page → silently logged out.

**3.6 — Frontend/backend route mismatches that 404 live features.** All confirmed by curl against the real backend:
| Frontend calls (`frontend/src/lib/api.ts`) | Backend actually has | Result |
|---|---|---|
| `teamAPI.sendInvitation` → `POST /api/team/projects/:id/invite` | `POST /api/team/invite` (flat, `projectId` in body) | **404**, confirmed live |
| `notesAPI.updateNote` → `PUT /api/notes/:id` | `PATCH /api/notes/:id` | **404**, confirmed live — editing a note is completely broken |
| `teamAPI.acceptInvitation` / `declineInvitation` → `/api/team/invitations/:token/accept\|decline` | not implemented anywhere | 404 |
| `teamAPI.removeColleague` → `DELETE /api/team/colleagues/:id` | not implemented | 404 |
| `userAPI.updateProfile` → `PUT /api/users/profile`, `updatePassword` → `PUT /api/users/password` | not implemented | 404 — you cannot edit your profile or change your password |
| `userAPI.inviteUserToProject` → `POST /api/team/projects/:id/invite-user` | not implemented (closest is `/api/team/invite`) | 404 |
| `aiAPI.analyzeTask` → `POST /api/ai/analyze-task` | not implemented (only `/chat`, `/suggest-tasks`, `/insights`) | 404 |

**3.7 — "Team members" and "Colleagues" are hardcoded stub endpoints that always return empty, even when data exists.**
`GET /api/team/colleagues`, `GET /api/team/projects/:id/members`, `GET /api/team/invitations/pending`, `GET /api/notifications`, and `GET /api/team/projects/:id/can-invite/:email` all `res.json([])` / a fixed value, ignoring the database entirely — despite real `ProjectMember`, `ColleagueRelation`, and `Notification` tables.
*Reproduce (confirmed live):* added Bob to a project via `/api/team/invite` (201 success), then `GET /api/team/projects/:id/members` for that same project still returns `[]`. Bob is a member in Postgres but invisible in the UI forever.

### Major

**3.8 — Focus Timer stats are permanently stuck at zero.** `/api/sessions/stats` is defined **twice** in `ultra-minimal.js` (once near line 1483 returning hardcoded zeros, once near line 1674 with a real Prisma query). Express uses the first match, so the real implementation is unreachable dead code.
*Reproduce (confirmed live):* started and completed a real focus session, then `GET /api/sessions/stats` → `{"totalSessions":0,"totalTime":0,"averageSession":0,"productivity":0}`.

**3.9 — Redis and the cache layer are entirely unused in production**, despite being a listed dependency and having a real implementation (`cacheservice.ts`). It's only imported by `routes/analytics.ts`, which `ultra-minimal.js` never loads.

**3.10 — `project.ownerId` is read in three components but the `Project` type only has a nested `owner` object** — the comparison is always `undefined === id`, i.e. always false.
- `simplepeoplesearch.tsx:195` (**live**, used on the People page) — the "projects you own" filter used to populate the invite dropdown is always empty, so inviting someone to a project you own doesn't work from this screen.
- `teammemberspopover.tsx:161` and `peoplesearch.tsx:40` (dead/unused component, see §3.13) — same bug, lower impact.

**3.11 — CORS origins are a hardcoded array in `ultra-minimal.js`**, not read from `CORS_ORIGIN` despite it being documented in `.env.example` and `docs/DEPLOY.md`. Changing `CORS_ORIGIN` in any host's dashboard will have zero effect; the allowed origins are frozen to `localhost:3000` and three specific old Vercel preview URLs.

**3.12 — Type errors suppressed by `next.config.mjs` are not noise — several are real bugs** surfaced by `tsc --noEmit`:
- `quicknotes.tsx`: `isPinned`/`isStarred` sent on note create/update but not accepted by the type the API expects — pin/star actions can silently send data the backend ignores or mishandle responses typed as `Note | undefined`.
- `globalsearch.tsx`: result `type` field is widened to `string`, defeating the discriminated union used to render different result kinds — can render the wrong UI for a result.
- `timercontext.tsx:132`: comparing a `'idle' | 'completed'` value against `'running'`/`'overtime'`/`'paused'` — a condition that can never be true, meaning a state-transition branch is permanently dead.

### Minor

**3.13 — Dead/orphaned code adds confusion and risk for future changes:**
- `frontend/src/components/people/peoplesearch.tsx` (`PeopleSearch`) — never imported anywhere; `SimplePeopleSearch` is the live component.
- `frontend/src/hooks/usewebglparticles.ts` (`useWebGLParticles`) — a real, working Three.js particle system, never imported or rendered anywhere.
- Backend: `server.ts`, `production-server.ts`, `fresh-server.ts`, `minimal-server.ts`, `nuclear-server.ts`, and the entire `controllers/`/`routes/`/`services/`/`middleware/` tree — unused (see §3.1/3.9).
- `deskscene.tsx`: `isLoggedIn` prop accepted but never read (`@typescript-eslint/no-unused-vars`).

**3.14 — Console noise.** `lib/api.ts` logs every request/response body (with the auth header redacted, at least) to the browser console in non-production builds; dozens of `console.log`/`console.error` calls throughout `ultra-minimal.js` and the frontend auth/nav flow (e.g. every navigation event logs twice). Not a security issue in prod (gated on `NODE_ENV`), but noisy in dev and worth trimming.

**3.15 — ESLint warnings worth fixing for consistency:** ~15 `react-hooks/exhaustive-deps` warnings (notification polling, colleague loading, search) that can cause stale data until a manual re-trigger; ~50 `@typescript-eslint/no-explicit-any`; several unused imports/vars; two `react/no-unescaped-entities`; `<img>` used instead of `next/image` in 6 places (LCP warning).

**3.16 — `sharp` is not installed**, so Next.js falls back to the slower built-in image optimizer in production — fine functionally, just a performance nit worth a one-line `npm i sharp` in Phase 2 polish.

**3.17 — Weak/example-looking secrets in local `.env`:** `GITHUB_WEBHOOK_SECRET="Saadbachaoui6475"` (looks like a personal password, not a generated secret) — unused anyway since `/api/github/status` is a stub and no webhook route exists. Low risk, but don't reuse this value for anything real.

---

## 4. Resume claims vs. what the code actually does

**Updated after Phase 2 (Critical + Major fixes).** All Critical and Major items in §3 are now fixed, tested live, and committed (one commit per fix — see git log). This section reflects the app as it stands now, not the pre-fix state audited in Phases 1. The original pre-fix verdicts are kept below each one, struck through, for the record.

| Claim | Verdict now | What changed |
|---|---|---|
| "Real-time multi-user editing with collision detection" | **Real-time: now true. Collision detection: still false, by design.** `useSocket()` is wired into `KanbanBoard` — it joins the project's room and refetches on `task-created`/`task-moved`/`task-updated`/`task-deleted` from any user. Verified with a scripted two-client Socket.IO test: a second client that made none of the REST calls received all four events in real time. Collision detection was explicitly **not** built (by your instruction) — this is last-write-wins, documented as a known limitation in `EXPLAIN.md` once written. | §3.2 fixed. ~~Previously: no real-time sync happened at all; `useSocket()` was never called anywhere.~~ |
| "OpenAI GPT-3.5 task automation" | **Partially true, with a caveat you should know about.** The feature is real and now uses `gpt-4o-mini` instead of `gpt-3.5-turbo` — OpenAI fully deprecated `gpt-3.5-turbo` (confirmed live: it 404s with `model_not_found`), so the literal "GPT-3.5" claim is no longer accurate to what's running, though the automation itself (chat, task suggestions, task analysis) is real and calls a real model. Separately: **your OpenAI account currently has no credits** (`insufficient_quota`), so none of the three AI endpoints will return real AI output until you add credits in the OpenAI dashboard — they fail cleanly / fall back to defaults in the meantime, they don't crash. | Model fixed in §4 of the fix log; credits are outside my control. |
| "Three.js interface with 60fps rendering and adaptive performance" | **Still false as shipped — left alone intentionally.** Per your explicit instruction, I did not wire in the Three.js particle hook. It's moved to `archive/frontend-unused-ui/usewebglparticles.ts` along with a note in `CHANGELOG.md`. The landing page is still CSS/Framer Motion, not WebGL. If this claim matters for an interview, the honest framing is "built a working Three.js particle system as a dependency-free hook; not currently wired into the shipped UI" — not "60fps adaptive rendering is live." | Unchanged by design — see "DO NOT" list. |
| Redis, PostgreSQL, and Prisma actually in use | **PostgreSQL + Prisma: still true**, unchanged — the core of the app. **Redis: still false, by design.** Per your explicit instruction, Redis was not wired in. `cacheservice.ts` is archived (`archive/backend-unused-server/services/cacheservice.ts`), and `ioredis`/`redis` are removed from `backend/package.json` entirely — there's no longer a dangling dependency implying Redis is used when it isn't. | Unchanged by design — see "DO NOT" list. Dependency removed so the package.json itself stops overstating what's used. |

**New things found and fixed while doing this pass that weren't in the original audit** (full detail in commit messages):
- `GET /api/projects` and `/:projectId` were leaking bcrypt password hashes to the client (§3.3 — now fixed with explicit selects everywhere a user is returned).
- A hardcoded JWT fallback secret existed alongside strict verification elsewhere — fixed with one shared sign/verify helper; server now refuses to start without `JWT_SECRET` set.
- Every single frontend API call doubled the `/api` prefix and 404'd whenever `NEXT_PUBLIC_API_BASE` wasn't set to a full external origin (the double-prefix bug in the original audit's §3.5 was scoped to one file; it was actually in `lib/api.ts` itself, affecting the entire app).
- Global Search silently discarded its real API response and always rendered 4 hardcoded fake results ("Sarah Wilson", "E-commerce Platform"...) regardless of query. Both `/api/search` and `/api/search/tasks` (used live by the kanban board's task search) were also stubs. All three now implemented and real.
- The `Notification`, `ProjectInvitation`, and `ColleagueRelation` Prisma models existed in the schema with no migration ever generated for them — the tables didn't exist in any database. This is almost certainly *why* those endpoints were stubbed in the first place rather than querying and crashing. Generated the missing migration; all four stub endpoints (`notifications`, `colleagues`, `pending invitations`, `project members`) now query real data.
- The duplicate-route bug in `/api/sessions/stats` is fixed, and the real implementation was also missing a `productivityScore` field the UI already expected — added.

---

## 5. What I did to produce this (for transparency)

Started Docker Postgres+Redis locally, ran the real Prisma migrations, started the actual production entrypoint (`ultra-minimal.js`) and the Next.js dev server pointed at it, then scripted the flows above with curl against the live server: register x2, login, create project, create task, move task, create/edit note, invite a teammate, start/complete a focus session, check notifications/colleagues/members. Every "confirmed live" item above is a real HTTP exchange from that session, not inference from reading source. No fixes have been made — the repo is untouched (local `.env`/`.env.local` were temporarily pointed at the local stack for testing; this is reverted before any fix work begins).

---

## Next step

This is everything from Phase 1. Nothing has been changed yet. Once you've reviewed this, I'll start Phase 2 in order: Critical → Major → Minor, one focused commit per fix, re-running the build/tests after each group.
