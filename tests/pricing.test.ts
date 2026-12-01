// Cost estimates at Anthropic API list prices.
import { describe, expect, it } from 'vitest';
import { callCost, normalizeModel, priceFor, sumParts, type Billable } from '../server/pricing.ts';

const call = (over: Partial<Billable>): Billable => ({ model: 'claude-opus-5-5', input: 0, cacheWrite: 0, cw1h: 0, cacheRead: 0, output: 0, fast: false, us: false, searches: 0, ...over });
const usd = (c: Billable) => sumParts(callCost(c)!);

describe('callCost', () => {
  it('matches the pricing page worked example (Opus 5.5, cache reads at 0.05x)', () => {
    // 10,000 uncached input + 40,000 cache reads + 15,000 output = $0.04 + $0.008 + $0.30.
    expect(usd(call({ input: 10_000, cacheRead: 40_000, output: 15_000 }))).toBeCloseTo(0.348, 10);
  });

  it('prices 1-hour cache writes at 2x input and 5-minute writes at 1.25x', () => {
    // Opus 5: 400K five-minute writes at $6.25 + 600K one-hour writes at $10.
    const parts = callCost(call({ model: 'claude-opus-5', cacheWrite: 1_000_000, cw1h: 600_000 }))!;
    expect(parts.cacheWrite).toBeCloseTo(2.5 + 6, 10);
  });

  it('doubles fast mode, adds 10% for US-only inference, and charges web searches', () => {
    expect(usd(call({ output: 1_000_000, fast: true, us: true }))).toBeCloseTo(20 * 2 * 1.1, 10);
    expect(callCost(call({ searches: 3 }))!.other).toBeCloseTo(0.03, 10);
  });

  it("uses each model's own cache-read price", () => {
    const reads = (model: string) => callCost(call({ model, cacheRead: 1_000_000 }))!.cacheRead;
    expect(reads('claude-fable-5')).toBeCloseTo(1, 10);
    expect(reads('claude-fable-5-1')).toBeCloseTo(0.25, 10);
    expect(reads('claude-opus-4-8')).toBeCloseTo(0.5, 10);
    expect(reads('claude-sonnet-5')).toBeCloseTo(0.2, 10);
    expect(reads('claude-sonnet-5-5')).toBeCloseTo(0.1, 10);
  });

  it('switches Claude Haiku 5.5 to its long-prompt prices above 100,000 prompt tokens', () => {
    expect(priceFor('claude-haiku-5-5', 100_000)!.input).toBe(0.1);
    expect(priceFor('claude-haiku-5-5', 100_001)!.input).toBe(0.5);
    expect(usd(call({ model: 'claude-haiku-5-5', input: 1_000, cacheRead: 100_000, output: 1_000_000 }))).toBeCloseTo((1_000 * 0.5 + 100_000 * 0.05 + 1_000_000 * 2.5) / 1e6, 10);
  });

  it('returns null for a model with no known price', () => {
    expect(callCost(call({ model: 'claude-instant-1', output: 10 }))).toBeNull();
  });
});

describe('normalizeModel', () => {
  it('reduces dated, Bedrock, Vertex and context-tagged ids to the API id', () => {
    expect(normalizeModel('claude-sonnet-4-20250514')).toBe('claude-sonnet-4');
    expect(normalizeModel('us.anthropic.claude-opus-4-5-20251101-v1:0')).toBe('claude-opus-4-5');
    expect(normalizeModel('claude-opus-4-5@20251101')).toBe('claude-opus-4-5');
    expect(normalizeModel('claude-opus-5-5[1m]')).toBe('claude-opus-5-5');
    expect(priceFor('claude-sonnet-4-20250514')!.output).toBe(15);
  });
});
