// The one canonical stand-in for GitHub (api.github.com and
// github.com both), run as its own process so the Playwright test (a
// separate process from the backend that actually calls it) can seed
// it over HTTP via POST /__control__/merge - a generic, one-level-deep
// merge into the stand-in's own `world`, implemented once in
// backend/src/testSupport/githubStandIn.ts and shared with every
// vitest suite that exercises it, instead of a second, hand-rolled,
// drifting copy of the same GitHub-shaped logic (strict redirect_uri,
// the human-facing authorize page, pagination, rate limits, ...).
const path = require('path');

const BACKEND_DIR = path.join(__dirname, '..', '..', '..', 'backend');
require(path.join(BACKEND_DIR, 'node_modules', 'ts-node')).register({
  project: path.join(BACKEND_DIR, 'tsconfig.json'),
  transpileOnly: true,
});
const { startGithubStandIn } = require(path.join(BACKEND_DIR, 'src', 'testSupport', 'githubStandIn.ts'));

const port = Number(process.env.PORT) || 5556;

startGithubStandIn(port).then((standIn) => {
  console.log(`[github-standin] listening on ${standIn.url}`);
});
