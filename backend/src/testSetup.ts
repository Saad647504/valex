import { afterEach, beforeAll } from 'vitest';

/**
 * The only outbound network call anywhere in this codebase is
 * lib/openai.ts's fetch to OpenAI, gated by `if (!apiKey) throw
 * AiUnavailableError()`. That gate only holds because OPENAI_API_KEY
 * happens to be empty in .env.local-dev - a real key left in someone's
 * shell environment, or a future CI secret, would silently make these
 * tests perform real (possibly billed, definitely non-deterministic)
 * network calls instead. Blocking fetch here makes that impossible
 * either way: with no key, lib/openai.ts never reaches it; with one,
 * the blocked call throws and the test fails loudly instead of quietly
 * talking to the real API.
 */
// Rejects rather than throwing synchronously - real fetch failures
// (DNS, refused connections) are promise rejections too, so a caller
// written against the real contract (an async function, a .catch) sees
// the same shape here.
async function blockedFetch(): Promise<never> {
  throw new Error(
    'Outbound network access is blocked during tests. If this test needs to simulate an external response (e.g. OpenAI), stub fetch for that one call instead of letting it reach the real network.'
  );
}

beforeAll(() => {
  globalThis.fetch = blockedFetch as unknown as typeof fetch;
});

afterEach(() => {
  // Restored after every test, in case one locally stubbed fetch to
  // simulate a response - nothing in a later test should reach the real
  // network just because an earlier one in the same file replaced it.
  globalThis.fetch = blockedFetch as unknown as typeof fetch;
});
