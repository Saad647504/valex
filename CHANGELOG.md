# Changelog

Everything fixed during the audit-and-repair pass (full detail and repro steps in `AUDIT.md`).

## Archived (not deleted)

Moved to `/archive` rather than deleted, in case anything in here turns out to be useful later. None of it was reachable from the running app before the move - this is a relocation, not a behavior change.

- `archive/backend-unused-server/` - the entire parallel TypeScript backend (`server.ts`, `production-server.ts`, `fresh-server.ts`, `minimal-server.ts`, `nuclear-server.ts`, and their `controllers/`, `routes/`, `services/`, `middleware/`, `types/`, `utils/`). The backend that actually runs is `backend/src/ultra-minimal.js` (that's what `package.json`'s `main`/`start` and `railway.json` point at) - none of this tree was ever imported by it. This is also why Redis was never actually connected: `services/cacheservice.ts` (the only thing that used `ioredis`) lived in this dead tree.
- `archive/frontend-unused-ui/usewebglparticles.ts` - a real, working Three.js particle-system hook that was never imported or rendered anywhere in the app.
- Removed `ioredis`, `redis`, and `@types/ioredis` from `backend/package.json`, and `three`/`@types/three` from `frontend/package.json` - none have any remaining references now that the two files above are archived.

## Fixed

(Being filled in as work progresses - see commit history for full detail in the meantime.)
