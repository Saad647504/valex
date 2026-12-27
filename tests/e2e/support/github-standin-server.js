// A tiny, purpose-built stand-in for api.github.com, used only by the one
// e2e spec that proves a finished task moves live for both browsers
// watching a board (specs/github-live.spec.ts). Seeded over HTTP (from the
// Playwright test, a separate process) via POST /__seed__, since the real
// stand-in in backend/src/testSupport/githubStandIn.ts can't be reached
// across that process boundary. No test in this suite calls the real
// GitHub - this is the server-side double standing in for it.
const http = require('http');

let installationToken = null;
let commit = null; // { sha, message, authorName, authorEmail, url, date }

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'POST' && url.pathname === '/__seed__') {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      installationToken = body.installationToken;
      commit = body.commit;
      return json(200, { ok: true });
    }

    const installMatch = /^\/app\/installations\/([^/]+)\/access_tokens$/.exec(url.pathname);
    if (req.method === 'POST' && installMatch) {
      if (!installationToken) return json(404, { message: 'not seeded' });
      return json(201, { token: installationToken, expires_at: new Date(Date.now() + 3600000).toISOString() });
    }

    const commitMatch = /^\/repos\/([^/]+)\/([^/]+)\/commits\/([^/?]+)$/.exec(url.pathname);
    if (req.method === 'GET' && commitMatch && commit && commit.sha === commitMatch[3]) {
      return json(200, {
        sha: commit.sha,
        html_url: commit.url,
        commit: { message: commit.message, author: { name: commit.authorName, email: commit.authorEmail, date: commit.date } },
        author: null,
      });
    }

    json(404, { message: `no stand-in route for ${req.method} ${url.pathname}` });
  });
});

const port = Number(process.env.PORT) || 5556;
server.listen(port, '127.0.0.1', () => {
  console.log(`[github-standin] listening on ${port}`);
});
