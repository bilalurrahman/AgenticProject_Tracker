// Token usage from Claude Code transcripts: counting rules, attribution and incremental reads,
// against throwaway transcript and project folders.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Project } from '../shared/types.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-usage-'));
const root = path.join(tmp, 'Projects');
const claude = path.join(tmp, 'claude');
const transcripts = path.join(claude, 'projects');
process.env.CLAUDE_CONFIG_DIR = claude;
process.env.TRACKER_DATA_DIR = path.join(tmp, 'data');
process.env.PROJECT_ROOT = root;

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const DAY = 86400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

interface Rec {
  id: string;
  out: number;
  cwd: string;
  session: string;
  t: string;
  inp?: number;
  cw?: number;
  cr?: number;
  model?: string;
}
const rec = (r: Rec) =>
  JSON.stringify({
    type: 'assistant',
    cwd: r.cwd,
    sessionId: r.session,
    timestamp: r.t,
    requestId: `req_${r.id}`,
    uuid: `u_${r.id}_${r.out}`,
    message: {
      id: r.id,
      model: r.model ?? 'claude-opus-5',
      content: [{ type: 'text', text: 'private message text' }],
      usage: { input_tokens: r.inp ?? 10, cache_creation_input_tokens: r.cw ?? 0, cache_read_input_tokens: r.cr ?? 0, output_tokens: r.out },
    },
  });

const project = (id: string, relPath: string): Project => ({ id, name: path.basename(relPath), relPath }) as unknown as Project;

describe('TranscriptReader', () => {
  it('counts each response once, keeping the largest value of each field', async () => {
    const { TranscriptReader } = await import('../server/usage.ts');
    const r = new TranscriptReader();
    const base = { id: 'msg_1', cwd: '/x', session: 's1', t: ago(1), cr: 500 };
    r.line(rec({ ...base, out: 1 })); // first content block: partial output count
    r.line(rec({ ...base, out: 1 }));
    r.line(rec({ ...base, out: 402 })); // last block: final count
    expect(r.calls.size).toBe(1);
    expect([...r.calls.values()][0]).toMatchObject({ input: 10, cacheRead: 500, output: 402 });
  });

  it('skips synthetic messages, other record types and broken lines', async () => {
    const { TranscriptReader } = await import('../server/usage.ts');
    const r = new TranscriptReader();
    r.line(rec({ id: 'msg_s', out: 0, inp: 0, cwd: '/x', session: 's', t: ago(1), model: '<synthetic>' }));
    r.line(JSON.stringify({ type: 'user', message: { content: 'what is my "usage"' } }));
    r.line('{"type":"assistant","usage": broken');
    expect(r.calls.size).toBe(0);
  });

  it('keeps session titles, preferring one the user set', async () => {
    const { TranscriptReader } = await import('../server/usage.ts');
    const r = new TranscriptReader();
    r.line(JSON.stringify({ type: 'ai-title', aiTitle: 'Generated title', sessionId: 's1' }));
    r.line(JSON.stringify({ type: 'custom-title', customTitle: 'My title', sessionId: 's1' }));
    expect(r.titles.get('s1')).toEqual({ ai: 'Generated title', custom: 'My title' });
  });
});

describe('readLinesFrom', () => {
  it('stops before a half-written line and picks it up after the file grows', async () => {
    const { readLinesFrom } = await import('../server/usage.ts');
    const f = path.join(tmp, 'grow.jsonl');
    fs.writeFileSync(f, 'one\ntwo\nthr');
    const seen: string[] = [];
    const consumed = await readLinesFrom(f, 0, (l) => seen.push(l));
    expect(consumed).toBe('one\ntwo\n'.length);
    fs.appendFileSync(f, 'ee\nfour\n');
    const more: string[] = [];
    const end = await readLinesFrom(f, consumed, (l) => more.push(l));
    expect(seen.slice(0, 2)).toEqual(['one', 'two']);
    expect(more).toEqual(['three', 'four']);
    expect(end).toBe(fs.statSync(f).size);
  });
});

describe('attributeFolder', () => {
  const projects = [
    { id: 'a', name: 'alpha', abs: path.join(root, 'alpha') },
    { id: 'b', name: 'beta', abs: path.join(root, 'group', 'beta') },
    { id: 'n', name: 'nested', abs: path.join(root, 'alpha', 'packages', 'nested') },
    { id: 'c', name: 'gamma', abs: path.join(root, 'two', 'c1') },
    { id: 'd', name: 'delta', abs: path.join(root, 'two', 'c2') },
  ];
  it('ties folders to the deepest project that contains them', async () => {
    const { attributeFolder } = await import('../server/usage.ts');
    expect(attributeFolder(path.join(root, 'alpha'), projects, root).projectId).toBe('a');
    expect(attributeFolder(path.join(root, 'alpha', 'src', 'ui'), projects, root).projectId).toBe('a');
    expect(attributeFolder(path.join(root, 'alpha', 'packages', 'nested', 'x'), projects, root).projectId).toBe('n');
  });
  it('ties a wrapper folder around exactly one project to that project', async () => {
    const { attributeFolder } = await import('../server/usage.ts');
    expect(attributeFolder(path.join(root, 'group'), projects, root).projectId).toBe('b');
  });
  it('explains folders that cannot be tied to one project', async () => {
    const { attributeFolder } = await import('../server/usage.ts');
    expect(attributeFolder(path.join(root, 'two'), projects, root)).toMatchObject({ reason: 'Folder above 2 projects' });
    expect(attributeFolder(path.join(root, 'loose'), projects, root)).toMatchObject({ label: 'loose', reason: 'Not a tracked project' });
    expect(attributeFolder(path.join(tmp, 'elsewhere'), projects, root)).toMatchObject({ reason: 'Outside the projects root' });
    expect(attributeFolder(path.join(tmp, 'Claude', 'scratch-workspaces', 'abc'), projects, root)).toMatchObject({ key: 'folder:claude-scratch' });
  });
  it.runIf(process.platform === 'win32')('ignores letter case on Windows', async () => {
    const { attributeFolder } = await import('../server/usage.ts');
    expect(attributeFolder(path.join(root, 'ALPHA').toUpperCase(), projects, root).projectId).toBe('a');
  });
});

describe('getUsage', () => {
  const alpha = path.join(root, 'alpha');
  const sessionDir = path.join(transcripts, 'enc-alpha');
  const main = path.join(sessionDir, 's1.jsonl');
  const projects = [project('a', 'alpha'), project('b', 'beta')];

  it('totals sessions, subagents, resumed copies and folders outside projects', async () => {
    fs.mkdirSync(alpha, { recursive: true });
    fs.mkdirSync(path.join(sessionDir, 's1', 'subagents', 'workflows', 'wf_1'), { recursive: true });
    fs.writeFileSync(main, [rec({ id: 'm1', out: 100, cr: 1000, cwd: alpha, session: 's1', t: ago(2) }), JSON.stringify({ type: 'ai-title', aiTitle: 'Build alpha', sessionId: 's1' })].join('\n') + '\n');
    // A workflow subagent five folders down, carrying its parent's session id.
    fs.writeFileSync(path.join(sessionDir, 's1', 'subagents', 'workflows', 'wf_1', 'agent-1.jsonl'), rec({ id: 'm2', out: 50, cwd: path.join(alpha, 'src'), session: 's1', t: ago(2), model: 'claude-sonnet-5' }) + '\n');
    // A resumed session repeats m1 in a new file: still counted once.
    fs.writeFileSync(path.join(sessionDir, 's2.jsonl'), [rec({ id: 'm1', out: 100, cr: 1000, cwd: alpha, session: 's1', t: ago(2) }), rec({ id: 'm3', out: 7, cwd: alpha, session: 's2', t: ago(40) })].join('\n') + '\n');
    // Outside the projects root, in a folder and its sub-folder: one row.
    fs.mkdirSync(path.join(transcripts, 'enc-other'), { recursive: true });
    fs.writeFileSync(
      path.join(transcripts, 'enc-other', 's3.jsonl'),
      [rec({ id: 'm4', out: 5, cwd: path.join(tmp, 'app'), session: 's3', t: ago(1) }), rec({ id: 'm5', out: 5, cwd: path.join(tmp, 'app', 'ui'), session: 's3', t: ago(1) })].join('\n') + '\n',
    );

    const { getUsage } = await import('../server/usage.ts');
    const r = await getUsage(projects, root);
    expect(r).toMatchObject({ enabled: true, found: true, files: 4 });
    const a = r.buckets.find((b) => b.projectId === 'a')!;
    expect(a).toMatchObject({ calls: 3, sessions: 2, output: 157, cacheRead: 1000, input: 30, total: 1187, unpricedCalls: 0 });
    // m1 Opus 5: 10 in, 1000 cache reads, 100 out; m2 Sonnet 5: 10 in, 50 out; m3 Opus 5: 10 in, 7 out.
    expect(a.cost).toBeCloseTo((10 * 5 + 1000 * 0.5 + 100 * 25 + 10 * 2 + 50 * 10 + 10 * 5 + 7 * 25) / 1e6, 12);
    expect(a.costParts.cacheRead).toBeCloseTo((1000 * 0.5) / 1e6, 12);
    expect(r.pricing).toMatchObject({ asOf: '2026-12-01', unpricedModels: [] });
    expect(a.sessionList.find((s) => s.id === 's1')).toMatchObject({ title: 'Build alpha', calls: 2, models: ['claude-opus-5', 'claude-sonnet-5'] });
    expect(a.weeks.at(-1)).toBe(1170); // this week: m1 + m2; m3 is 40 days old
    const outside = r.buckets.filter((b) => !b.projectId);
    expect(outside).toHaveLength(1);
    expect(outside[0]).toMatchObject({ reason: 'Outside the projects root', calls: 2 });
    expect(r.totals.calls).toBe(5);
    expect(r.buckets[0].projectId).toBe('a'); // projects come before folders
    expect(JSON.stringify(r)).not.toContain('private message text');
  });

  it('reads only what was appended, without counting anything twice', async () => {
    const { getUsage } = await import('../server/usage.ts');
    fs.appendFileSync(main, rec({ id: 'm6', out: 1, cwd: alpha, session: 's1', t: ago(0) }) + '\n');
    const r = await getUsage(projects, root);
    expect(r.buckets.find((b) => b.projectId === 'a')).toMatchObject({ calls: 4, output: 158 });
    expect(r.totals.calls).toBe(6);
  });

  it('reports a missing transcripts folder and the off switch', async () => {
    const { getUsage, resetUsage } = await import('../server/usage.ts');
    const { updateSettings } = await import('../server/config.ts');
    fs.mkdirSync(root, { recursive: true });
    updateSettings({ usage: { enabled: true, transcriptsDir: path.join(tmp, 'nope') } });
    resetUsage();
    expect(await getUsage(projects, root)).toMatchObject({ enabled: true, found: false, buckets: [] });
    updateSettings({ usage: { enabled: false, transcriptsDir: transcripts } });
    expect(await getUsage(projects, root)).toMatchObject({ enabled: false, found: false });
  });
});
