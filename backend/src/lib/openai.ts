import { prisma } from '@/lib/prisma';

export class AiUnavailableError extends Error {
  constructor() {
    super('AI_UNAVAILABLE');
  }
}

/**
 * The one deliberate non-"unavailable" outcome below (a 4xx that isn't one
 * of the specific codes callOpenAI already treats as unavailable) - kept
 * distinct from AiUnavailableError so the catch-all around the whole
 * request/response below can tell "we decided this on purpose" apart from
 * "something just failed" without re-wrapping it.
 */
class OpenAiRequestFailedError extends Error {}

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

const AI_REQUEST_TIMEOUT_MS = 20_000;

/**
 * Throws AiUnavailableError for anything that means "AI just isn't
 * usable right now" (no key configured, quota exhausted, bad key,
 * deprecated/missing model, or the request just hanging past
 * AI_REQUEST_TIMEOUT_MS) so routes can degrade gracefully instead of
 * 500ing or hanging forever themselves.
 */
export async function callOpenAI(messages: ChatMessage[], options: { maxTokens?: number; temperature?: number } = {}): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new AiUnavailableError();

  // Real OpenAI by default - only ever pointed elsewhere by a test/CI
  // setup that also controls OPENAI_API_KEY (see testSupport/aiStandIn.ts),
  // never by anything a real deployment would set.
  const baseUrl = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS);

  // One try/catch around the whole request *and* reading its answer -
  // the 20s timeout above has to cover both (a response whose headers
  // arrive but whose body stalls is still "not answering"), and any
  // failure here other than the one deliberate throw below (a network
  // error, the abort firing, a response that doesn't even parse as
  // JSON) means the same thing: the AI just isn't usable right now.
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-6-luna',
        messages,
        max_completion_tokens: options.maxTokens ?? 150,
        temperature: options.temperature ?? 0.7,
        reasoning_effort: 'none',
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: { code?: string; type?: string } };
      const code = body.error?.code;
      const type = body.error?.type;
      // The key, the question and the answer never belong in a log -
      // only enough to see *why* OpenAI said no (e.g. no credit left),
      // which the status/code/type alone already say.
      console.error(`OpenAI request failed: status=${response.status} code=${code ?? 'none'} type=${type ?? 'none'}`);
      // Any 5xx is OpenAI's own side breaking, same as being unreachable
      // at all. A plain 4xx that isn't one of the specific codes below is
      // left as a generic error instead - more likely our own request
      // being malformed than "unavailable", and worth actually
      // surfacing rather than quietly hiding forever.
      const unavailable =
        response.status >= 500 ||
        [401, 404, 429].includes(response.status) ||
        ['insufficient_quota', 'model_not_found', 'invalid_api_key', 'credit_balance_exhausted'].includes(code ?? '') ||
        type === 'insufficient_quota';
      if (unavailable) throw new AiUnavailableError();
      throw new OpenAiRequestFailedError('OpenAI API request failed');
    }

    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? '';
  } catch (err) {
    if (err instanceof AiUnavailableError) throw err;
    if (err instanceof OpenAiRequestFailedError) throw new Error(err.message);
    throw new AiUnavailableError();
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * The system prompt already asks the model for plain text, but this
 * strips the markers anyway in case it slips one in - "**", "__",
 * backticks and "#" headings are removed outright (never turned into
 * HTML - nothing here is ever rendered as markup), leaving their plain
 * content behind. Line breaks and "- "/"1. " list markers are left
 * alone; they already read fine without any rendering.
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/`+/g, '')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]*/gm, '');
}

/**
 * "Suggest someone" always picks by the same least-open-work rule, on
 * the server exactly as in the demo - this only asks the model for a
 * short, friendlier sentence saying why, when it's available. Never
 * lets a bad/unparseable answer change who got picked.
 */
export async function explainAssignmentChoice(params: {
  chosenName: string;
  taskTitle: string;
  workloads: Array<{ name: string; openTaskCount: number }>;
}): Promise<string | null> {
  try {
    const summary = params.workloads.map((w) => `${w.name}: ${w.openTaskCount} open task${w.openTaskCount === 1 ? '' : 's'}`).join(', ');
    const reason = await callOpenAI(
      [
        {
          role: 'user',
          content: `A task titled "${params.taskTitle}" was just assigned to ${params.chosenName}, the team member with the least open work. Current open-task counts: ${summary}. In one short, friendly sentence (under 20 words), say why ${params.chosenName} got it. Reply with only that sentence.`,
        },
      ],
      { maxTokens: 60, temperature: 0.4 }
    );
    const trimmed = reason.trim();
    return trimmed.length > 0 && trimmed.length < 200 ? trimmed : null;
  } catch {
    return null;
  }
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
