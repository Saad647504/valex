import { prisma } from '@/lib/prisma';

export class AiUnavailableError extends Error {
  constructor() {
    super('AI_UNAVAILABLE');
  }
}

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

/**
 * Throws AiUnavailableError for anything that means "AI just isn't
 * usable right now" (no key configured, quota exhausted, bad key,
 * deprecated/missing model) so routes can degrade gracefully instead of
 * 500ing.
 */
export async function callOpenAI(messages: ChatMessage[], options: { maxTokens?: number; temperature?: number } = {}): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new AiUnavailableError();

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages,
      max_tokens: options.maxTokens ?? 150,
      temperature: options.temperature ?? 0.7,
    }),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: { code?: string; type?: string } };
    const code = body.error?.code;
    const type = body.error?.type;
    const unavailable =
      [401, 404, 429].includes(response.status) ||
      ['insufficient_quota', 'model_not_found', 'invalid_api_key', 'credit_balance_exhausted'].includes(code ?? '') ||
      type === 'insufficient_quota';
    if (unavailable) throw new AiUnavailableError();
    throw new Error('OpenAI API request failed');
  }

  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? '';
}

const AI_DEMO_LIMIT = 5;
const AI_DAILY_LIMIT = 30;
const AI_RESET_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface AiQuotaResult {
  allowed: boolean;
  limit?: number;
  isDemo?: boolean;
  message?: string;
}

/**
 * Demo accounts get a lifetime cap, real accounts a daily cap that rolls
 * over every 24h. Increments first, then checks - if two concurrent
 * requests both read a count just under the limit, only one should
 * actually get through; whichever pushes it over the limit is
 * compensated back out rather than silently granted an extra request.
 */
export async function checkAiQuota(userId: string): Promise<AiQuotaResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isDemo: true, aiRequestCount: true, aiRequestResetAt: true },
  });
  if (!user) return { allowed: false, message: 'User not found' };

  const limit = user.isDemo ? AI_DEMO_LIMIT : AI_DAILY_LIMIT;
  const now = new Date();
  let { aiRequestCount } = user;

  if (!user.isDemo && now.getTime() - user.aiRequestResetAt.getTime() >= AI_RESET_WINDOW_MS) {
    await prisma.user.update({ where: { id: userId }, data: { aiRequestCount: 0, aiRequestResetAt: now } });
    aiRequestCount = 0;
  }

  const limitMessage = user.isDemo
    ? `You've used all ${limit} AI requests available in this demo sandbox. Sign up for a free account to get ${AI_DAILY_LIMIT} AI requests per day.`
    : `You've reached your daily limit of ${limit} AI requests. It resets in 24 hours.`;

  if (aiRequestCount >= limit) return { allowed: false, limit, isDemo: user.isDemo, message: limitMessage };

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { aiRequestCount: { increment: 1 } },
    select: { aiRequestCount: true },
  });

  if (updated.aiRequestCount > limit) {
    await prisma.user.update({ where: { id: userId }, data: { aiRequestCount: { decrement: 1 } } });
    return { allowed: false, limit, isDemo: user.isDemo, message: limitMessage };
  }

  return { allowed: true };
}
