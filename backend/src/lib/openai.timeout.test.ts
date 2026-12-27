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
