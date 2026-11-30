import { describe, expect, it } from 'vitest';
import { extractFromMarkdown, statusFromCell, shapeTitle, crossRef, classifyHeading } from '../server/scanner/extract.ts';
import { parseMarkdown, stripInline } from '../server/scanner/markdown.ts';

const opts = { projectId: 'p', file: 'TODO.md', role: 'other' as const };

describe('markdown parser', () => {
  it('keeps line numbers and skips fenced code', () => {
    const doc = parseMarkdown('# T\n\n```\n- [ ] not a task\n```\n- [ ] real\n');
    const items = doc.blocks.filter((b) => b.type === 'list_item');
    expect(items).toHaveLength(1);
    expect(items[0].line).toBe(6);
  });
  it('reads tables with escaped pipes', () => {
    const doc = parseMarkdown('| A | B |\n|---|---|\n| x \\| y | `a|b` |\n');
    const t = doc.blocks.find((b) => b.type === 'table');
    expect(t && t.type === 'table' && t.rows[0].cells).toEqual(['x | y', '`a|b`']);
  });
  it('never produces HTML when stripping', () => {
    expect(stripInline('**bold** <script>alert(1)</script> [link](http://x)')).toBe('bold alert(1) link');
  });
});

describe('task extraction', () => {
  it('reads checkboxes with every marker', () => {
    const md = '## Tasks\n- [ ] open one\n- [x] done one\n- [~] doing one\n- [!] stuck one\n- [-] dropped one\n';
    const r = extractFromMarkdown(md, opts);
    expect(r.tasks.map((t) => [t.title, t.status])).toEqual([
      ['open one', 'todo'],
      ['done one', 'done'],
      ['doing one', 'in_progress'],
      ['stuck one', 'blocked'],
    ]);
    expect(r.tasks[0].writeback).toBe(true);
    expect(r.tasks[0].source).toEqual({ file: 'TODO.md', line: 2, kind: 'checkbox' });
  });

  it('uses section headings and strikethrough', () => {
    const md = '## Remaining / next\n1. **Ship it.** soon\n~~2. **Old thing**~~ **Done 2026-08-20.**\n\n## Known gaps\n- **Gap one.** detail\n- ~~**Fixed gap**~~ resolved\n';
    const r = extractFromMarkdown(md, opts);
    expect(r.tasks.map((t) => [t.title, t.status])).toEqual([
      ['Ship it', 'todo'],
      ['Old thing', 'done'],
    ]);
    expect(r.issues.map((i) => i.title)).toEqual(['Gap one']);
  });

  it('does not treat ordinary prose sections as tasks', () => {
    const md = '## Architecture\n- uses a queue\n- has three services\n\n### Fixed driver results\n**Revenue** — something\n';
    expect(extractFromMarkdown(md, opts).tasks).toHaveLength(0);
  });

  it('turns "Done — X" headings into completed tasks and labelled bullets into sub-tasks', () => {
    const md = '## Done — Shipped the parser (2026-07-30)\n- detail one\n\n## Deployment (in progress, 2026-07-28)\n- **Done:** IIS site\n- **Open:** run the migration\n';
    const r = extractFromMarkdown(md, opts);
    const by = Object.fromEntries(r.tasks.map((t) => [t.title, t]));
    expect(by['Shipped the parser'].status).toBe('done');
    expect(by['Shipped the parser'].description).toContain('detail one');
    expect(by['Deployment'].status).toBe('in_progress');
    expect(by['IIS site'].status).toBe('done');
    expect(by['run the migration'].status).toBe('todo');
  });

  it('reads status tables and gap columns, dropping parts already marked ✅', () => {
    const md = '## Readiness\n| Area | Live status | Release gap |\n|---|---|---|\n| Auth | Usable: yes | Browser smoke |\n| Docs | Pilot spine | a ✅; b |\n| Sign | Implemented | x ✅ |\n';
    const r = extractFromMarkdown(md, opts);
    const titles = r.tasks.map((t) => `${t.title}:${t.status}`);
    expect(titles).toEqual(['Auth:done', 'Browser smoke:todo', 'Docs:in_progress', 'b:todo', 'Sign:done']);
  });

  it('resolves plan IDs from completion markers elsewhere in the document', () => {
    const md = '- **Week 1:** R1 ✅ · R2 **partial**\n\n## P0\n| ID | Fix | Effort | Depends |\n|---|---|---|---|\n| R1 | First | 1d | — |\n| R2 | Second | 2d | R1 |\n| R3 | Third | 1d | — |\n';
    const r = extractFromMarkdown(md, opts);
    expect(r.tasks.map((t) => [t.title, t.status, t.priority])).toEqual([
      ['R1 · First', 'done', 'critical'],
      ['R2 · Second', 'in_progress', 'critical'],
      ['R3 · Third', 'todo', 'critical'],
    ]);
    expect(r.tasks[1].dependencies).toEqual(['R1']);
  });

  it('reads milestone tables with fractional progress', () => {
    const md = '## Milestones\n| | Status |\n|---|---|\n| **M0** Spike | **Done.** |\n| **M1** Core | **Done bar two.** |\n| **M2** Hardening | **7 of 7 deliverables** |\n';
    const r = extractFromMarkdown(md, opts);
    expect(r.milestones.map((m) => [m.name, m.status, m.progress])).toEqual([
      ['M0 Spike', 'done', 100],
      ['M1 Core', 'in_progress', null],
      ['M2 Hardening', 'done', 100],
    ]);
  });

  it('extracts documented status and "as of" dates', () => {
    const r = extractFromMarkdown('# Matrix\n\n**Date:** 2026-09-06\n**Status:** active readiness tracker\n', opts);
    expect(r.asOf).toBe('2026-09-06');
    expect(r.documentedStatus?.text).toBe('active readiness tracker');
  });
});

describe('helpers', () => {
  it('maps status cells by their lead word', () => {
    expect(statusFromCell('Usable: bootstrap, orgs')?.status).toBe('done');
    expect(statusFromCell('Pilot spine: list/detail')?.status).toBe('in_progress');
    expect(statusFromCell('🟢🟡')?.status).toBe('in_progress');
    expect(statusFromCell('Own surface as of 2026')).toBeNull();
  });
  it('shapes titles from bold leads and labels', () => {
    expect(shapeTitle('**Title here.** and more').title).toBe('Title here');
    expect(shapeTitle('**Open with the business:** the auditor cannot read circulars').title).toBe('the auditor cannot read circulars');
    expect(shapeTitle('**Username form:** sAMAccountName vs UPN').title).toBe('Username form');
  });
  it('classifies headings', () => {
    expect(classifyHeading('Open items for the client')).toBe('blocked');
    expect(classifyHeading('What is not built yet')).toBe('backlog');
    expect(classifyHeading('Fixed driver results')).toBe('neutral');
    expect(classifyHeading('Done (earlier, verified)')).toBe('done');
    expect(classifyHeading('Deliberate omissions')).toBe('skip');
  });
  it('cross-references ignore the plan table itself', () => {
    expect(crossRef('R9', ['| R9 | done |'])).toBeNull();
  });
});
