import { afterEach, describe, expect, it, vi } from 'vitest';
import { callOpenAI } from '@/lib/openai';

describe('the test-wide network guard (src/testSetup.ts)', () => {
  const originalKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    process.env.OPENAI_API_KEY = originalKey;
  });

  it('fetch itself is blocked, not silently a no-op', async () => {
    await expect(fetch('https://example.com')).rejects.toThrow(/network/i);
  });

  it('a real OPENAI_API_KEY would still never reach the network - the call fails loudly instead of silently succeeding', async () => {
    // .env.local-dev leaves this empty, which is why callOpenAI never
    // even tries fetch today - but that's an accident of this one env
    // file, not a guarantee. Simulating a populated key here proves the
    // guard holds even when that accident doesn't.
    process.env.OPENAI_API_KEY = 'sk-this-would-be-a-real-looking-key';
    await expect(callOpenAI([{ role: 'user', content: 'hi' }])).rejects.toThrow(/network/i);
  });

  it('a test may still stub fetch for one call, and the guard returns right after', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'stubbed' } }] }),
    }));
    process.env.OPENAI_API_KEY = 'sk-stubbed-for-this-test-only';
    await expect(callOpenAI([{ role: 'user', content: 'hi' }])).resolves.toBe('stubbed');
    vi.unstubAllGlobals();

    // The very next call, in a fresh test, must be blocked again - a
    // stub from one test must never leak into the next.
  });

  it('the previous test\'s stub did not leak - fetch is blocked again here', async () => {
    await expect(fetch('https://example.com')).rejects.toThrow(/network/i);
  });
});
