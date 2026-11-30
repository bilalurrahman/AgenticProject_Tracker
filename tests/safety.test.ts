import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isInside, resolveInsideRoot, assertMarkdown, AccessError } from '../server/safety.ts';
import { parseStatus, runGit } from '../server/scanner/git.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-safety-'));
fs.mkdirSync(path.join(root, 'proj'));
fs.writeFileSync(path.join(root, 'proj', 'README.md'), '# x\n');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('filesystem guards', () => {
  it('allows paths inside the root', () => {
    expect(resolveInsideRoot(root, 'proj/README.md')).toBe(path.join(root, 'proj', 'README.md'));
  });
  it.each(['../outside.md', 'proj/../../x.md', '/etc/passwd', 'C:/Windows/win.ini', '\\\\server\\share\\a.md', 'a\0b'])('refuses %s', (p) => {
    expect(() => resolveInsideRoot(root, p)).toThrow(AccessError);
  });
  it('compares paths structurally, not by prefix', () => {
    expect(isInside('/a/b', '/a/bc')).toBe(false);
    expect(isInside('/a/b', '/a/b/c')).toBe(true);
  });
  it('only exposes Markdown', () => {
    expect(() => assertMarkdown('x/.env')).toThrow(AccessError);
    expect(() => assertMarkdown('x/README.md')).not.toThrow();
  });
});

describe('git', () => {
  it('parses porcelain status including ahead/behind', () => {
    const s = parseStatus('## main...origin/main [ahead 2, behind 1]\n M src/a.ts\nA  b.ts\n?? new/\nR  old.md -> new.md\n');
    expect(s.branch).toBe('main');
    expect(s.upstream).toBe('origin/main');
    expect([s.ahead, s.behind]).toEqual([2, 1]);
    expect([s.modified, s.staged, s.untracked, s.renamed]).toEqual([1, 2, 1, 1]);
    expect(s.changedFiles.map((f) => f.path)).toContain('new.md');
  });
  it('parses a branch with no upstream', () => {
    expect(parseStatus('## feature/x\n').upstream).toBeUndefined();
  });
  it('refuses any non read-only git command', async () => {
    await expect(runGit(root, ['commit', '-m', 'x'])).rejects.toThrow(/not allowed/);
    await expect(runGit(root, ['stash', 'pop'])).rejects.toThrow(/Only/);
    await expect(runGit(root, ['log', '--output=evil.txt'])).rejects.toThrow(/Forbidden/);
  });
});
