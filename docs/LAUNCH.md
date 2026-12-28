# Launching the redesign (merging `redesign` into `main`)

This is a plain checklist for turning the already-live app over to the
`redesign` branch's code. **Nothing here has been run.** It's written
so the steps can be followed in order by hand, checking the result of
each one before moving to the next.

The live site today runs whatever is on `main`, deployed from the
existing Render (backend) and Vercel (frontend) services connected to
the existing Neon database. This list assumes those three already
exist and are working - it's not the first-time setup in
[DEPLOY.md](DEPLOY.md), it's the cutover from the old code to the new.

## 1. Back up the live database first

Before anything else touches it:

1. Neon dashboard → the production project → **Backups** (or **Branches** -
   Neon lets you branch the database at its current point, which is
   effectively a free, instant backup you can restore from or query
   without touching the live one).
2. If Neon's own backup/branch isn't enough for comfort, also take a
   `pg_dump` of the live `DATABASE_URL` to a local file and keep it
   somewhere safe until launch is confirmed good.
3. Note the exact timestamp. If anything below goes wrong on real
   data, this is the point to come back to.

## 2. Generate a new `JWT_SECRET`

Run `openssl rand -base64 32` to produce a new one - don't reuse the
value already in Render, and don't reuse the one in any local `.env`.
Keep it somewhere safe (password manager); it gets pasted into Render
in step 4. Rotating it signs every currently-logged-in user out once
it takes effect (their existing tokens stop verifying) - mention this
if anyone's actively using the live site.

## 3. Merge `redesign` into `main`

1. Confirm CI is green on `redesign`'s latest commit first - this list
   assumes it is.
2. Open a pull request from `redesign` into `main` (or merge directly,
   whichever this repo normally does) and merge it. A regular merge,
   not a rebase/squash that rewrites `redesign`'s own history, keeps
   the commit trail this session built intact.
3. This alone does **not** deploy anything by itself if Render/Vercel
   auto-deploy is tied to `main` - which is the next two steps.

## 4. Render (backend) - settings to check or set, by exact name

Open the backend service's **Environment** tab and go through every
one of these (matches `render.yaml`'s `envVars` list):

| Env var | What to do |
|---|---|
| `DATABASE_URL` | Leave as-is - same live Neon connection string as before. |
| `JWT_SECRET` | Replace with the new value from step 2. |
| `OPENAI_API_KEY` | Leave as-is, unless it needs rotating too - not required for this redesign. |
| `CORS_ORIGIN` | Leave as-is (the live Vercel URL) - redesign didn't change domains. |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_SLUG`, `FRONTEND_ORIGIN` | Leave as-is if GitHub linking is already set up live - redesign didn't change any of these. Only touch them if the GitHub App itself needs recreating (see [DEPLOY.md](DEPLOY.md) section 5). |
| `NODE_VERSION` | Leave as `22.12.0`. |
| `NODE_ENV` | Leave as `production`. |

Then either:
- If this service auto-deploys on push to `main`: the merge in step 3
  triggers it on its own once you save the `JWT_SECRET` change above
  (or trigger a manual deploy if the env change alone doesn't).
- Otherwise: **Manual Deploy → Deploy latest commit** from the
  dashboard, after confirming it's pointed at `main`.

Render will run the exact commands in `render.yaml`:
`npm install --include=dev && npx prisma generate && npm run build`,
then on start, `npx prisma migrate deploy && npm start` - the same
migration step already dry-run earlier this session against a copy of
the live schema with old data, with no data loss.

## 5. Vercel (frontend) - settings to check, by exact name

Open the frontend project's **Environment Variables**:

| Env var | What to do |
|---|---|
| `NEXT_PUBLIC_API_BASE` | Leave as-is - same Render URL. |
| `NEXT_PUBLIC_WS_URL` | Leave as-is - same Render URL. |

Nothing else is read by the frontend (confirmed by searching the
frontend source for every `NEXT_PUBLIC_*` reference - just these two).
Redeploy from `main` the same way as always - if Vercel auto-deploys
on push, the merge in step 3 already triggered it.

## 6. GitHub App

Not touched by this redesign. If it's already configured on the live
services, leave it alone entirely. [DEPLOY.md section
5](DEPLOY.md#5-github-app-optional---lets-a-project-link-its-commits)
is the reference if it ever needs recreating from scratch.

## 7. After both are live: checks

In order, on the real production URL:

1. Visit the site. If the backend had spun down, expect the "waking
   up the server" banner, then the normal app.
2. Sign in with an existing real account (not a new one) and confirm
   its projects, tasks, and notes all still look right - this is the
   step that would show anything the migration got wrong on old data.
3. Create a task, edit it, delete it. Confirm it behaves.
4. Open the Notes view, open a note, and confirm the new **Cancel**
   button is there and closes without saving.
5. Ask the AI assistant something as a signed-in user and confirm it
   answers for real (or shows the real "unavailable" message if
   OpenAI has no credit) - never the demo's canned answer.
6. Open the same project in a second signed-in browser/window and
   confirm a live update (move a task) still shows up in both without
   a refresh.
7. If GitHub linking is set up: confirm an existing linked project
   still shows connected, and that a commit referencing a task number
   still closes it.
8. Watch Render's logs for a few minutes for anything unexpected on
   startup or on real traffic.

## 8. Rollback, if something's wrong

1. **Code**: in Render/Vercel, redeploy the previous commit (the one
   `main` was at before this merge) from each dashboard's deploy
   history - this reverts the running code without touching git
   history.
2. **Database**: this redesign's migrations are additive (new tables/
   columns, no drops confirmed during this session's dry run against
   old data) - so rolling back the *code* while leaving the *migrated*
   schema in place should be safe. Only restore the step-1 backup/
   branch if the data itself looks wrong, since that loses anything
   written after the backup was taken.
3. **Secrets**: if `JWT_SECRET` was already rotated and rolled back
   code expects the old one, put the old secret back in Render too -
   otherwise every session (old and new code alike) gets signed out
   again.
4. Re-run the checks in step 7 against the rolled-back deploy before
   considering it recovered.
