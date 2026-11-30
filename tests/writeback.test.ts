// End-to-end: discovery → analysis → write-back, against a throwaway projects root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-root-'));
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-data-'));
process.env.PROJECT_ROOT = root;
process.env.TRACKER_DATA_DIR = data;

beforeAll(() => {
  fs.mkdirSync(path.join(root, 'alpha'));
  fs.writeFileSync(path.join(root, 'alpha', 'package.json'), JSON.stringify({ name: 'alpha', description: 'Alpha app', dependencies: { react: '^18' } }));
  fs.writeFileSync(path.join(root, 'alpha', 'README.md'), '# Alpha\n\nAlpha is a small test application used by the tracker tests.\n\n## TODO\n- [ ] First task that wraps onto\n  a second line\n- [x] Second task\n', 'utf8');
  fs.mkdirSync(path.join(root, 'empty'));
  fs.mkdirSync(path.join(root, 'group', 'inner'), { recursive: true });
  fs.writeFileSync(path.join(root, 'group', 'inner', 'main.py'), 'print(1)\n');
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(data, { recursive: true, force: true });
});

describe('scan + write-back', () => {
  it('discovers projects and reports skipped folders', async () => {
    const { scanAll } = await import('../server/portfolio.ts');
    const snap = await scanAll('test');
    expect(snap.projects.map((p) => p.relPath).sort()).toEqual(['alpha', 'group/inner']);
    expect(snap.skipped).toEqual([{ path: 'empty', reason: 'Empty folder' }]);
    const alpha = snap.projects.find((p) => p.id === 'alpha')!;
    expect(alpha.description).toBe('Alpha is a small test application used by the tracker tests.');
    expect(alpha.counts).toMatchObject({ total: 2, done: 1, todo: 1 });
    expect(alpha.progress).toBe(50);
    expect(alpha.stack).toContain('React');
    const inner = snap.projects.find((p) => p.relPath === 'group/inner')!;
    expect(inner.name).toBe('group');
    expect(inner.type).toBe('Script / automation');
  });

  it('previews, refuses a stale hash, then writes with a backup', async () => {
    const { getSnapshot } = await import('../server/portfolio.ts');
    const { previewWriteback, applyWriteback } = await import('../server/writeback.ts');
    const { setTaskOverride } = await import('../server/state.ts');
    const { reassemble } = await import('../server/portfolio.ts');
    let snap = await getSnapshot();
    let alpha = snap.projects.find((p) => p.id === 'alpha')!;
    const task = alpha.tasks.find((t) => t.title.startsWith('First task'))!;
    expect(task.title).toBe('First task that wraps onto a second line');

    setTaskOverride(task.id, { projectId: 'alpha', title: task.title, docStatus: task.docStatus, docPriority: task.docPriority }, { status: 'done' });
    snap = reassemble();
    alpha = snap.projects.find((p) => p.id === 'alpha')!;
    const t2 = alpha.tasks.find((t) => t.id === task.id)!;
    expect(t2.status).toBe('done');
    expect(t2.docStatus).toBe('todo');

    const before = fs.readFileSync(path.join(root, 'alpha', 'README.md'), 'utf8');
    const prev = previewWriteback(alpha, t2);
    expect(prev.supported).toBe(true);
    expect(prev.before).toBe('- [ ] First task that wraps onto');
    expect(prev.after).toBe('- [x] First task that wraps onto');
    // Preview never writes.
    expect(fs.readFileSync(path.join(root, 'alpha', 'README.md'), 'utf8')).toBe(before);

    expect(() => applyWriteback(alpha, t2, '0'.repeat(64))).toThrow(/changed after the preview/);
    applyWriteback(alpha, t2, prev.fileHash);
    const after = fs.readFileSync(path.join(root, 'alpha', 'README.md'), 'utf8');
    expect(after).toBe(before.replace('- [ ] First task', '- [x] First task'));
    expect(fs.readdirSync(path.join(data, 'backups'))).toHaveLength(1);
  });

  it('refuses write-back for non-checkbox items', async () => {
    const { previewWriteback } = await import('../server/writeback.ts');
    const { getSnapshot } = await import('../server/portfolio.ts');
    const alpha = (await getSnapshot()).projects.find((p) => p.id === 'alpha')!;
    const fake = { ...alpha.tasks[0], writeback: false, source: { file: 'README.md', line: 6, kind: 'list' as const } };
    expect(previewWriteback(alpha, fake).supported).toBe(false);
  });
});
