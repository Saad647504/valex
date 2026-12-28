import http, { createServer, type Server } from 'http';

/**
 * A tiny server that answers exactly like OpenAI's chat completions
 * endpoint, so callOpenAI (pointed here via OPENAI_BASE_URL) can't
 * tell the difference - but the reply is controlled by this process,
 * not a real (billed, non-deterministic) network call.
 *
 * Which of the modes a request gets is read out of the last user
 * message's own content, prefixed with "STANDIN:" - the test asking the
 * question already controls that text, so no separate control channel
 * is needed. Anything with no recognized prefix gets a plain, harmless
 * answer.
 */
export interface AiStandIn {
  url: string;
  close: () => Promise<void>;
}

interface ChatMessage {
  role: string;
  content: string;
}

function reply(content: string): string {
  return JSON.stringify({ choices: [{ message: { content } }] });
}

export async function startAiStandIn(): Promise<AiStandIn> {
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      let lastUserMessage = '';
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { messages?: ChatMessage[] };
        const userMessages = (body.messages ?? []).filter((m) => m.role === 'user');
        lastUserMessage = userMessages[userMessages.length - 1]?.content ?? '';
      } catch {
        // Malformed body - falls through to the default "good answer" below.
      }

      if (lastUserMessage.includes('STANDIN:500')) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Internal server error' } }));
        return;
      }

      if (lastUserMessage.includes('STANDIN:TIMEOUT')) {
        // Never responds at all - callOpenAI's own 20s AbortController is
        // what's supposed to end this, not anything this server does.
        return;
      }

      if (lastUserMessage.includes('STANDIN:USELESS')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(reply("I'm not sure what you mean - could you tell me more?"));
        return;
      }

      if (lastUserMessage.includes('STANDIN:MARKDOWN')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(reply('# Heading\n**Fix mobile navigation**\nUse `npm test` and __run it__ first.\n- one\n- two'));
        return;
      }

      const addTaskMatch = /STANDIN:ADD_TASK\(([^)]*)\)/.exec(lastUserMessage);
      if (addTaskMatch) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(reply(`ADD_TASK: ${addTaskMatch[1]}\n\nSure, adding that now.`));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(reply('Here is a good, genuinely helpful answer.'));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('AI stand-in failed to bind a port.');

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

interface FetchLikeInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

interface FetchLikeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  /** Just enough of Headers for client.ts's own `.get(name)` calls (Link, Retry-After, X-RateLimit-Remaining) - Node's http already lowercases incoming header names, so a case-insensitive lookup is just a lowercase key read. */
  headers: { get: (name: string) => string | null };
}

/**
 * src/testSetup.ts blocks the real global fetch in every test, on
 * purpose, so nothing can ever reach the real OpenAI by accident. A test
 * that genuinely wants to reach the (local, loopback-only) stand-in
 * instead stubs fetch with this for its own duration - a minimal shim
 * over Node's http module covering only what callOpenAI actually calls
 * on a response (.ok, .status, .json()), including honoring the same
 * AbortSignal callOpenAI's own 20s timeout uses.
 */
export function nodeHttpFetch(url: string, init: FetchLikeInit = {}): Promise<FetchLikeResponse> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: init.method ?? 'GET',
        headers: init.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const text = Buffer.concat(chunks).toString('utf8');
          const rawHeaders = res.headers;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            json: async () => (text ? JSON.parse(text) : {}),
            headers: {
              get: (name: string) => {
                const value = rawHeaders[name.toLowerCase()];
                return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
              },
            },
          });
        });
      }
    );
    req.on('error', reject);

    const signal = init.signal;
    if (signal) {
      const abort = () => {
        req.destroy();
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      };
      if (signal.aborted) {
        abort();
        return;
      }
      signal.addEventListener('abort', abort);
    }

    if (init.body) req.write(init.body);
    req.end();
  });
}
