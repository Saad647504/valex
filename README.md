# Valex

Valex is a Kanban board for small teams: columns, cards, comments, checklists, and a focus timer, all updating live as people work. It also links GitHub commits to tasks, so pushing "fixes PROJ-42" finishes that task automatically.

**Live:** https://valex-delta.vercel.app

![The board, with a few tasks across three columns](docs/board-screenshot.png)

## How it works

**Live updates.** Every board is a Socket.IO room. A move, a new task, a comment - anyone else looking at that board sees it immediately, no refresh.

**The order of cards.** When you drop a card between two others, it doesn't get a new integer position (which would mean renumbering every card below it). Instead it gets a float roughly halfway between its new neighbours' own positions. Two people moving cards into the same column at the same time take a database lock scoped to that column first, so they can't both read the same neighbours and compute the same midpoint. If a gap between two cards has been split so many times it's too small to split again, that column's positions are renumbered back out to evenly spaced integers.

**The GitHub connection.** A project owner installs a GitHub App on a repository and picks it from the ones the app can see. From then on, every commit and pull request GitHub sends a webhook for is checked for a task reference like "PROJ-42" in its message; if the commit reached the repository's default branch, that task is marked done.

**The demo, without an account.** "Try demo" loads a board with sample people and sample tasks, entirely in the browser - no account, no server round trip for the data itself. Signing up afterward offers to bring your demo projects along into the new, real account.

## A hard problem: two people, the same moment

Every task has two identifiers: a long random id (used internally, never shown) and a short per-project number like `PROJ-42` (the one people actually see and reference in commits).

The random id needs no coordination at all between two people creating a task at the same instant - it's generated independently for each row, and two of them colliding is practically impossible. The short number is the hard part: it has to go out in order, and never be used twice, *per project*, so handing it out with "read the current highest number, then save highest + 1" has an obvious race - two concurrent requests can both read the same highest number and both save the same next one. Valex hands it out instead with one atomic SQL statement (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`) that the database itself serializes, so two people creating a task in the same project at the same moment can never receive the same number.

## Running it locally

You'll need Node 22+, Docker (for a local Postgres), and nothing else.

```sh
docker compose up -d db

cd backend
cp .env.local-dev.example .env.local-dev
npm install
npm run db:migrate:dev
FRONTEND_ORIGIN=http://localhost:3000 npm run dev   # :5001

# in a second terminal
cd frontend
npm install
NEXT_PUBLIC_API_BASE=http://localhost:5001 NEXT_PUBLIC_WS_URL=http://localhost:5001 npm run dev   # :3000
```

Open http://localhost:3000. The GitHub connection and the AI assistant need their own API keys (see `backend/.env.local-dev.example`) and are skipped without them - everything else works.

### Tests

```sh
cd backend && npm test        # unit/integration, against the same local Postgres
cd tests/e2e && npm test       # browser tests - see tests/e2e/README.md for the extra setup they need
```

## Honest limits

The backend is a free Render instance - it sleeps after inactivity and can take up to a minute to wake back up on the next request. There's no email service: invites and notifications are all in-app, nothing is sent to anyone's inbox.

## History

First built in summer 2025; rebuilt in December 2026.

## License

MIT, see [LICENSE](LICENSE). Font credits in [FONTS.md](FONTS.md).

## Contact

sbach081@uottawa.ca
