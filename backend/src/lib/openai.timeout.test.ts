import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiUnavailableError, callOpenAI } from '@/lib/openai';

describe('callOpenAI gives up instead of hanging forever', () => {
  const originalKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    process.env.OPENAI_API_KEY = originalKey;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('throws AiUnavailableError after 20s when OpenAI never responds, instead of hanging indefinitely', async () => {
    process.env.OPENAI_API_KEY = 'sk-stubbed-for-this-test-only';
    vi.useFakeTimers();

    // Simulates OpenAI just never answering - never resolves, never
    // rejects, on its own. The only way out is whatever callOpenAI does
    // with the abort signal it's given.
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('This operation was aborted');
              err.name = 'AbortError';
              reject(err);
            });
          })
      )
    );

    const pending = expect(callOpenAI([{ role: 'user', content: 'hi' }])).rejects.toBeInstanceOf(AiUnavailableError);
    await vi.advanceTimersByTimeAsync(20_000);
    await pending;
  });
});

describe('callOpenAI always gives the one AI_UNAVAILABLE outcome on a genuine failure, not a raw error', () => {
  const originalKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    process.env.OPENAI_API_KEY = originalKey;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('a plain network error from fetch itself (not an abort) still becomes AiUnavailableError, not a raw error', async () => {
    process.env.OPENAI_API_KEY = 'sk-stubbed-for-this-test-only';
    // What Node's own fetch throws for a real network failure (DNS,
    // connection refused, TLS...) - a generic TypeError, never named
    // "AbortError". Only the timeout's own abort used to be handled.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fetch failed')))
    );

    await expect(callOpenAI([{ role: 'user', content: 'hi' }])).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it('a response that parses as JSON but throws while being read also becomes AiUnavailableError', async () => {
    process.env.OPENAI_API_KEY = 'sk-stubbed-for-this-test-only';
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')),
        })
      )
    );

    await expect(callOpenAI([{ role: 'user', content: 'hi' }])).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it('the 20s limit also covers reading the answer, not just getting a response at all', async () => {
    process.env.OPENAI_API_KEY = 'sk-stubbed-for-this-test-only';
    vi.useFakeTimers();

    // Headers arrive right away (the fetch() call itself resolves), but
    // the body never finishes - a response.json() that hangs forever
    // unless the same abort signal fetch() got reaches it too.
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                const err = new Error('This operation was aborted');
                err.name = 'AbortError';
                reject(err);
              });
            }),
        })
      )
    );

    const pending = expect(callOpenAI([{ role: 'user', content: 'hi' }])).rejects.toBeInstanceOf(AiUnavailableError);
    await vi.advanceTimersByTimeAsync(20_000);
    await pending;
  });

  it('still leaves a genuinely-ours 4xx (not one of the specific unavailable cases) as a plain error, not AI_UNAVAILABLE', async () => {
    process.env.OPENAI_API_KEY = 'sk-stubbed-for-this-test-only';
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 400,
          json: () => Promise.resolve({ error: { code: 'some_other_code' } }),
        })
      )
    );

    await expect(callOpenAI([{ role: 'user', content: 'hi' }])).rejects.not.toBeInstanceOf(AiUnavailableError);
  });
});
