# Valex

A task board for small teams. Move a task, and everyone on the board sees it move.

**[Try it live](https://valex-delta.vercel.app)** (press **Try demo**, no account needed)

![Two people on the same board. Saad moves a card and it moves on Maya's screen, then Maya finishes another one](docs/live.webp)

**Built with** TypeScript, Next.js, Express, Socket.IO, PostgreSQL and Prisma. Tested with Vitest and Playwright.

## What it does

- **Live boards.** Cards, comments and checklists update on every open screen, without a refresh.
- **Commits that finish tasks.** Connect a GitHub repository, push `fixes FLY-4`, and that card moves to Done.
- **A focus timer.** The time you spend is saved on the task.
- **An AI assistant.** Ask it what to do first, or for task ideas. If the AI is down, the rest of the app keeps working.
- **Roles.** Owner, admin, member and viewer, checked by the server on every request.

## How a move reaches your teammate

```mermaid
flowchart LR
  you["Your browser<br/>Next.js"] -->|"1. move the task"| api["Server<br/>Express"]
  api -->|"2. check the role, save"| db[("Database<br/>PostgreSQL")]
  api -->|"3. task moved"| team["Teammates' browsers<br/>Socket.IO"]
  gh["GitHub"] -->|"commit: fixes FLY-4"| api
```

Your card moves right away, before the server answers. The server checks that you're allowed to move it, saves it, and only then tells the other people on that board.

## Four problems I had to solve

**Two people create a task at the same moment.** Tasks have short numbers, like `FLY-4`. If the server read the last number and added one, two people could get the same one. So the database does both in a single step:

```sql
INSERT INTO project_task_counters ("projectId", "lastValue") VALUES ($1, 1)
ON CONFLICT ("projectId") DO UPDATE SET "lastValue" = project_task_counters."lastValue" + 1
RETURNING "lastValue"
```

**Two people drop a card in the same place.** A card gets a position halfway between its two neighbours, so the other cards don't have to be renumbered. A lock on the column makes the second person wait for the first, so two cards never land on the same position.

**The connection drops.** After a reconnect, the server sees a new visitor, and live updates used to stop without any warning. The browser now joins its boards again and loads what it missed.

**GitHub sends the same commit twice, or the server misses it.** Every message from GitHub is checked with a signature, and a commit can finish a task only once. When you open a board, Valex also checks for commits it missed.

## Tests

More than 300 server tests, using a real PostgreSQL database. About 60 browser tests run in Chromium, Firefox and WebKit, and a shorter set at phone size. All of them run on GitHub with every push.

```sh
cd backend && npm test
cd tests/e2e && npm test    # setup: tests/e2e/README.md
```

## Run it yourself

You need Node 22 or newer, and Docker for the database.

```sh
docker compose up -d db

cd backend
cp .env.local-dev.example .env.local-dev
npm install
npm run db:migrate:dev
FRONTEND_ORIGIN=http://localhost:3000 npm run dev

# in a second terminal
cd frontend
npm install
NEXT_PUBLIC_API_BASE=http://localhost:5001 NEXT_PUBLIC_WS_URL=http://localhost:5001 npm run dev
```

Then open http://localhost:3000. GitHub and the AI assistant need their own keys (see `backend/.env.local-dev.example`). Everything else works without them.

## Good to know

- The server runs on a free plan and falls asleep when nobody uses it. The first visit can take up to a minute.
- Valex doesn't send emails. Invites and notifications stay inside the app.
- I built the first version in summer 2025 and rebuilt it in December 2026. The old one is still here, under the tag [`v1`](https://github.com/Saad647504/valex/tree/v1).

[MIT license](LICENSE) · [Font credits](FONTS.md) · [sbach081@uottawa.ca](mailto:sbach081@uottawa.ca)
