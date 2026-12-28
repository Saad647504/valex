# Deploying Valex (free tier)

Three services, all free, no credit card required for any of them as of this writing:

| Service | Host | Why |
|---|---|---|
| Postgres | [Neon](https://neon.tech) | Free tier has no 90-day expiry (unlike Render's free Postgres). |
| Backend (Express + Socket.IO) | [Render](https://render.com) | Needs a long-running process for WebSockets - not deployable to serverless (Vercel functions, etc). Free web services spin down after ~15 min idle and take up to a minute to wake on the next request; the frontend now shows a "waking up the server" banner during that window instead of looking broken. |
| Frontend (Next.js) | [Vercel](https://vercel.com) | Best-supported host for Next.js. |

Do these in order - each step needs something from the one before it.

## 1. Neon (database)

1. Create a free account at neon.tech, create a new project (any region/name).
2. On the project dashboard, find the **connection string**. Neon shows two variants - make sure you copy the **direct connection** one, *not* the "pooled"/"pgbouncer" one. The direct one's hostname does **not** have `-pooler` in it. We don't need connection pooling: the backend is one long-running process holding a single Prisma client, not a pool of serverless functions.
3. It looks like: `postgresql://<user>:<password>@<host>.neon.tech/<dbname>?sslmode=require`
4. **Don't paste this into chat with me.** Put it in `backend/.env` locally as `DATABASE_URL="<the connection string>"`, tell me it's there, and I'll run `npx prisma migrate deploy` against it from here to create all the tables. I won't need to see the actual value.
5. Keep this connection string somewhere safe (a password manager) - you'll paste it into Render's dashboard in step 2.

## 2. Render (backend)

1. Create a free account at render.com and connect your GitHub account.
2. New → Blueprint → select this repo. Render will read `render.yaml` at the repo root and pre-configure almost everything (free plan, root directory `backend`, build/start commands, health check). You just need to fill in the secrets it prompts for:

   | Env var | Value | Where it comes from |
   |---|---|---|
   | `DATABASE_URL` | the Neon direct connection string | step 1 |
   | `JWT_SECRET` | a long random string, e.g. run `openssl rand -base64 32` locally and paste the output | generate it yourself - don't reuse the one in your local `.env` |
   | `OPENAI_API_KEY` | your OpenAI API key | your OpenAI dashboard - optional, the AI assistant just stays unavailable without it |
   | `CORS_ORIGIN` | `http://localhost:3000` for now | you'll update this in step 4 once you have the real Vercel URL |

   The GitHub connection (`GITHUB_APP_*`, `FRONTEND_ORIGIN`) isn't set up yet at this point - the app works fine without it, it just won't offer connecting a project to GitHub until step 5.

   (If you'd rather not use the Blueprint flow: New → Web Service → connect the repo → set **Root Directory** to `backend`, **Build Command** to `npm install --include=dev && npx prisma generate && npm run build`, **Start Command** to `npx prisma migrate deploy && npm start`, **Plan** to Free, then add the same env vars above.)
3. Deploy. First deploy takes a few minutes (installing deps + running the migration against Neon).
4. Once it's live, copy the service URL Render gives you, something like `https://valex-backend-xxxx.onrender.com`. You'll need this for step 3.
5. Sanity check: visit `https://<your-render-url>/health` in a browser - should return `{"status":"OK",...}`.

## 3. Vercel (frontend)

1. Create a free account at vercel.com, connect GitHub, import this repo.
2. When configuring the project: set **Root Directory** to `frontend`. Vercel auto-detects Next.js for everything else.
3. Add these env vars (Project Settings → Environment Variables):

   | Env var | Value |
   |---|---|
   | `NEXT_PUBLIC_API_BASE` | your Render URL from step 2.4, e.g. `https://valex-backend-xxxx.onrender.com` |
   | `NEXT_PUBLIC_WS_URL` | the same Render URL |

   Both are needed because the frontend (Vercel) and backend (Render) are on different domains - the Next.js same-origin proxy rewrite only applies when these are unset, and there's no backend to proxy to on Vercel's side anyway.
4. Deploy. Copy the resulting URL, e.g. `https://valex.vercel.app`.

## 4. Close the loop: tell Render about the real frontend URL

Go back to the Render dashboard → your backend service → Environment → update `CORS_ORIGIN` to your actual Vercel URL from step 3.4 (e.g. `https://valex.vercel.app`). Comma-separate if you need more than one origin (e.g. a Vercel preview URL too). Save - Render will redeploy automatically.

## 5. GitHub App (optional - lets a project link its commits)

Needs both URLs from steps 2 and 3, so it comes after them, not before.

1. On GitHub: Settings → Developer settings → GitHub Apps → New GitHub App.
2. **Homepage URL**: the Vercel URL from step 3.4.
3. **Callback URL** (under "Identifying and authorizing users"): `<your-vercel-url>/app/github`, and check "Request user authorization (OAuth) during installation".
4. **Webhook**: Active. **Webhook URL**: `<your-render-url>/api/github/webhook`. **Webhook secret**: generate one yourself (e.g. `openssl rand -base64 32`) and keep it - it goes into Render below too.
5. **Repository permissions**: Contents - Read-only, Pull requests - Read-only. (Metadata is read-only by default and can't be changed.)
6. **Subscribe to events**: Push, Pull request.
7. **Where can this GitHub App be installed**: either option works - "Only on this account" is simplest if it's just for your own repos.
8. Create the app. On its settings page: note the **App ID**, generate and download a **private key** (a `.pem` file), and note the **Client ID** and a generated **Client secret**.
9. Back in Render (your backend service → Environment), add:

   | Env var | Value |
   |---|---|
   | `GITHUB_APP_ID` | the App ID from step 5.8 |
   | `GITHUB_APP_PRIVATE_KEY` | the whole `.pem` file's contents, with real newlines replaced by the two characters `\n` (Render's editor can't store a literal newline) |
   | `GITHUB_APP_CLIENT_ID` | from step 5.8 |
   | `GITHUB_APP_CLIENT_SECRET` | from step 5.8 |
   | `GITHUB_WEBHOOK_SECRET` | the one you generated in step 5.4 |
   | `GITHUB_APP_SLUG` | the app's URL slug, e.g. `your-app-name` from `github.com/apps/your-app-name` |
   | `FRONTEND_ORIGIN` | your exact Vercel URL from step 3.4, **no trailing slash** |

   Save - Render redeploys. The app works the same without any of this; a project just won't offer a GitHub connection until it's set.

## 6. Verify

- Visit the Vercel URL. If the backend had gone to sleep, you should see the "waking up the server" banner for up to a minute, then the app loads normally.
- Register an account, create a project, add a task.
- Open the same project in a second browser (or incognito window) logged in as a second user who's a member of that project. Move a task in one window - it should update in the other within a second or two, no refresh needed.
- Try the AI Assistant chat. If your OpenAI account has no credits, you'll see a clear "AI Assistant is currently unavailable" message, not an error or a fake response.
- If you set up the GitHub App in step 5: connect a project to a repository, push a commit there whose message references a task number (e.g. "fixes PROJ-1"), and confirm that task is marked done once the commit reaches the repository's default branch.

## Notes

- There is no email service. Invites and notifications are all in-app; nothing is sent to anyone's inbox.
