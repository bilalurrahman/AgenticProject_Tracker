// Anthropic API list prices, for estimating what Claude Code usage would cost on the API.
//
// Source: https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-01).
// USD per million tokens: base input, 5-minute cache writes, 1-hour cache writes, cache reads
// (hits and refreshes) and output. Rules from the same page:
// - Fast mode costs exactly twice the standard rates on every model that has it, and the cache
//   multipliers apply on top, so every token category doubles.
// - US-only inference (inference_geo "us") multiplies every category by 1.1.
// - Claude Haiku 5.5 charges more when a request's prompt (input + cache writes + cache reads)
//   is over 100,000 tokens.
// - Web search costs $10 per 1,000 searches, on top of tokens.
// Claude Pro and Max plans are not billed per token, so for them this is what the same usage
// would cost on the API, not what was paid.

import type { CostParts } from '../shared/types.ts';

export const PRICES_AS_OF = '2026-12-01';
export const PRICES_SOURCE = 'https://platform.claude.com/docs/en/about-claude/pricing';

export interface Price {
  input: number;
  cw5m: number;
  cw1h: number;
  cacheRead: number;
  output: number;
}

const p = (input: number, cw5m: number, cw1h: number, cacheRead: number, output: number): Price => ({ input, cw5m, cw1h, cacheRead, output });

const FABLE_5_2 = p(8, 10, 16, 0.2, 40);
const FABLE_5_1 = p(10, 12.5, 20, 0.25, 50);
const FABLE_5 = p(10, 12.5, 20, 1, 50);
const OPUS_5_5 = p(4, 5, 8, 0.2, 20);
const OPUS_5 = p(5, 6.25, 10, 0.5, 25);
const OPUS_4_1 = p(15, 18.75, 30, 1.5, 75);
const SONNET_5_5 = p(2, 2.5, 4, 0.1, 10);
const SONNET_5 = p(2, 2.5, 4, 0.2, 10);
const SONNET_4 = p(3, 3.75, 6, 0.3, 15);
const HAIKU_5_5 = p(0.1, 0.125, 0.2, 0.01, 0.5);
const HAIKU_5_5_LONG = p(0.5, 0.625, 1, 0.05, 2.5);
const HAIKU_4_5 = p(1, 1.25, 2, 0.1, 5);

const TABLE: Record<string, Price> = {
  'claude-fable-5-2': FABLE_5_2,
  'claude-mythos-5-2': FABLE_5_2,
  'claude-fable-5-1': FABLE_5_1,
  'claude-mythos-5-1': FABLE_5_1,
  'claude-fable-5': FABLE_5,
  'claude-mythos-5': FABLE_5,
  'claude-opus-5-5': OPUS_5_5,
  'claude-opus-5': OPUS_5,
  'claude-opus-4-8': OPUS_5,
  'claude-opus-4-7': OPUS_5,
  'claude-opus-4-6': OPUS_5,
  'claude-opus-4-5': OPUS_5,
  'claude-opus-4-1': OPUS_4_1,
  'claude-opus-4': OPUS_4_1,
  'claude-opus-4-0': OPUS_4_1,
  'claude-sonnet-5-5': SONNET_5_5,
  'claude-sonnet-5': SONNET_5,
  'claude-sonnet-4-6': SONNET_4,
  'claude-sonnet-4-5': SONNET_4,
  'claude-sonnet-4': SONNET_4,
  'claude-sonnet-4-0': SONNET_4,
  'claude-haiku-5-5': HAIKU_5_5,
  'claude-haiku-4-5': HAIKU_4_5,
};

const HAIKU_LONG_PROMPT = 100_000;
const WEB_SEARCH_USD = 10 / 1000;

/** Reduce provider spellings (dates, Bedrock/Vertex decorations, context tags) to the API id. */
export function normalizeModel(model: string): string {
  return model
    .toLowerCase()
    .trim()
    .replace(/^(?:[a-z]{2}\.)?anthropic\./, '') // Bedrock: anthropic.claude-…, us.anthropic.claude-…
    .replace(/\[[^\]]*\]$/, '') // claude-opus-5-5[1m]
    .replace(/@.*$/, '') // Vertex: claude-opus-4-5@20251101
    .replace(/-v\d+(?::\d+)?$/, '') // Bedrock: …-v1:0
    .replace(/-\d{8}$/, ''); // dated snapshot: …-20250514
}

/** The list price for a model and prompt size, or null when the model is not in the table. */
export function priceFor(model: string, promptTokens = 0): Price | null {
  const id = normalizeModel(model);
  if (id === 'claude-haiku-5-5' && promptTokens > HAIKU_LONG_PROMPT) return HAIKU_5_5_LONG;
  return TABLE[id] ?? null;
}

export interface Billable {
  model: string;
  input: number;
  /** All cache writes; `cw1h` of them were 1-hour writes, the rest 5-minute. */
  cacheWrite: number;
  cw1h: number;
  cacheRead: number;
  output: number;
  fast: boolean;
  us: boolean;
  searches: number;
}

/** Estimated USD for one API response, split by what it paid for; null for an unknown model. */
export function callCost(c: Billable): CostParts | null {
  const price = priceFor(c.model, c.input + c.cacheWrite + c.cacheRead);
  if (!price) return null;
  const m = (c.fast ? 2 : 1) * (c.us ? 1.1 : 1) / 1e6;
  const cw1h = Math.min(c.cw1h, c.cacheWrite);
  return {
    input: c.input * price.input * m,
    cacheWrite: ((c.cacheWrite - cw1h) * price.cw5m + cw1h * price.cw1h) * m,
    cacheRead: c.cacheRead * price.cacheRead * m,
    output: c.output * price.output * m,
    other: c.searches * WEB_SEARCH_USD,
  };
}

export function sumParts(x: CostParts): number {
  return x.input + x.cacheWrite + x.cacheRead + x.output + x.other;
}
