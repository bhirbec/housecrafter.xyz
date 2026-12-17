// Answers the agent loop's rounds through the API's own route (`agentRoutes`, api/src/agent.ts) with
// the real key: the application's runtime, metered. Every call is priced from the usage OpenAI
// reports and written to a ledger; a call that could take the ledger past the cap is not made.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { AgentReply, AgentRequest } from '@housecrafter/agent';
import { agentRoutes } from '../../../api/src/agent.ts';
import type {} from '../../../api/src/auth.ts';
import { loadConfig } from '../../../api/src/config.ts';
import type { Driver, RoundUsage } from './types.ts';

/**
 * USD per million tokens, standard tier, read from https://developers.openai.com/api/docs/pricing on the
 * date given. A model not listed here is not called: add it with the date its price was read.
 */
export const PRICES: Record<string, { input: number; cached: number; output: number; checked: string }> = {
  'gpt-5.4-mini': { input: 0.75, cached: 0.075, output: 4.5, checked: '2026-12-16' },
  'gpt-5.4-nano': { input: 0.2, cached: 0.02, output: 1.25, checked: '2026-12-16' },
  'gpt-5.4': { input: 2.5, cached: 0.25, output: 15, checked: '2026-12-16' },
  'gpt-5.6-luna': { input: 0.2, cached: 0.02, output: 1.2, checked: '2026-12-16' },
};

/** What the output of one round may cost at most: the route leaves the reply's length to the model, the suite does not. */
const MAX_OUTPUT_TOKENS = 6000;

/** The little of Fastify the suite drives. */
interface App {
  addHook(name: 'onRequest', hook: (request: { userId?: string }) => Promise<void>): void;
  register(plugin: unknown, options: { prefix: string }): Promise<void>;
  inject(options: { method: 'POST'; url: string; payload: unknown }): Promise<{ statusCode: number; json(): unknown }>;
}

export interface OpenAIOptions {
  /** Defaults to the API's own default (OPENAI_MODEL, else api/src/config.ts). */
  model?: string;
  /** JSON-lines file every call is appended to; its total is what the cap is held against. */
  ledger: string;
  capUsd: number;
}

export function ledgerTotal(path: string): number {
  if (!existsSync(path)) return 0;
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .reduce((sum, line) => sum + ((JSON.parse(line) as { usd?: number }).usd ?? 0), 0);
}

export async function openaiDriver(options: OpenAIOptions): Promise<Driver> {
  if (!process.env.OPENAI_API_KEY_FILE && !process.env.OPENAI_API_KEY) throw new Error('Set OPENAI_API_KEY_FILE to the key file the API reads (api/README.md).');
  // The route never sees a session here: the suite calls it in-process, past the Clerk hook.
  const config = loadConfig({ ...process.env, CLERK_JWT_KEY: 'unused-by-the-eval-suite', ...(options.model ? { OPENAI_MODEL: options.model } : {}) });
  config.agentRateLimit = { max: 10_000, windowMs: 60_000 };
  const model = config.openai.model;
  const price = PRICES[model];
  if (!price) throw new Error(`No verified price for ${model}: add it to PRICES with the date it was checked before spending on it.`);
  mkdirSync(dirname(options.ledger), { recursive: true });
  const rounds: RoundUsage[] = [];

  const metered = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    body.max_completion_tokens = MAX_OUTPUT_TOKENS;
    const text = JSON.stringify(body);
    // Three characters a token overstates JSON and English alike, which is the side to err on.
    const worst = ((text.length / 3) * price.input + MAX_OUTPUT_TOKENS * price.output) / 1e6;
    const spent = ledgerTotal(options.ledger);
    if (spent + worst > options.capUsd) throw new Error(`Budget: $${spent.toFixed(4)} spent, this call could add $${worst.toFixed(4)}, cap $${options.capUsd}. Not sent.`);
    const res = await fetch(url, { ...init, body: text });
    const data = (await res.clone().json().catch(() => null)) as { usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } } | null;
    const input = data?.usage?.prompt_tokens ?? 0;
    const cached = data?.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const output = data?.usage?.completion_tokens ?? 0;
    // A call that failed before OpenAI counted anything is booked at its worst case, not at nothing.
    const usd = data?.usage ? ((input - cached) * price.input + cached * price.cached + output * price.output) / 1e6 : res.ok ? worst : 0;
    const round = { inputTokens: input, cachedTokens: cached, outputTokens: output, usd };
    rounds.push(round);
    appendFileSync(options.ledger, `${JSON.stringify({ at: new Date().toISOString(), model, status: res.status, ...round })}\n`);
    return res;
  }) as unknown as typeof fetch;

  // Fastify is the API's dependency, not the suite's: loaded from api/node_modules.
  const require = createRequire(new URL('../../../api/package.json', import.meta.url));
  const app = (require('fastify') as () => App)();
  app.addHook('onRequest', async (request) => {
    request.userId = 'eval-suite';
  });
  await app.register(agentRoutes(config, metered), { prefix: '/api' });

  return {
    label: `openai:${model}${process.env.OPENAI_REASONING_EFFORT ? `/${process.env.OPENAI_REASONING_EFFORT}` : ''}`,
    rounds,
    async send(request: AgentRequest): Promise<AgentReply> {
      const res = await app.inject({ method: 'POST', url: '/api/agent', payload: request });
      const body = res.json() as { message?: AgentReply['message']; error?: { message?: string } };
      if (res.statusCode !== 200 || !body.message) throw new Error(`Server error ${res.statusCode}: ${body.error?.message ?? 'no message'}`);
      return { message: body.message };
    },
  };
}
