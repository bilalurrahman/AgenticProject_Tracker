// Per-project raw analysis: stack, Git, documentation and extracted items. No dashboard state
// is applied here — see finalize.ts — so overrides can be re-applied without rescanning.

import fs from 'node:fs';
import path from 'node:path';
import type { DocFile, DocRole, DocumentedStatus, GitInfo, Issue, Milestone, Settings, SourceRef } from '../../shared/types.ts';
import type { DiscoveredProject } from './discovery.ts';
import { detectStack, type StackResult } from './stack.ts';
import { emptyGit, readDocCommitDates, readGitInfo } from './git.ts';
import { extractFromMarkdown, type RawTask } from './extract.ts';
import { readText, walk, lowerSet } from './fswalk.ts';
import { stripInline, findAnyDate } from './markdown.ts';

export interface RawProject {
  disc: DiscoveredProject;
  stack: StackResult;
  git: GitInfo;
  docs: DocFile[];
  tasks: (RawTask & { projectId: string })[];
  milestones: Milestone[];
  issues: Issue[];
  description?: string;
  descriptionSource?: string;
  documentedStatus?: DocumentedStatus;
  pausedHint?: { text: string; date?: string; source: SourceRef };
  claimsClean?: SourceRef;
  fileActivity?: string;
  scanErrors: string[];
  scanMs: number;
  scannedAt: string;
}

export function docRole(rel: string): DocRole {
  const base = path.basename(rel).toLowerCase().replace(/\.(md|markdown)$/, '');
  if (/^readme\b/.test(base)) return 'readme';
  if (/(test|qa)[-_ ]?(cases?|execution|report|plan|results?|scenarios?)|deploy|running|guide|quickstart|runbook|setup|install|contributing|^agents$|^claude$|migration|handover|glossary|terminology|^\d+-(running|testing|deployment)/.test(base)) return 'guide';
  if (/^(todo|tasks?|backlog|issues)$/.test(base)) return 'todo';
  if (/(roadmap|milestones?|\bplan\b)/.test(base)) return 'roadmap';
  if (/(changelog|history|releases?|release[-_ ]notes)/.test(base)) return 'changelog';
  if (/(progress|status|development|handoff|hand-off|delivery[-_ ]log|remediation|conformance|tracker|notes|worklog)/.test(base)) return 'progress';
  if (/(design|architecture|spec|prd|\bsad\b|\bsdd\b|product|adr)/.test(base)) return 'design';
  return 'other';
}

const BOILERPLATE = /(generated with \[?angular cli|bootstrapped with \[?create react app|this template (should|provides)|getting started with (create react app|vite))/i;
/** Paragraphs that talk about the docs or give agent instructions rather than describe the project. */
const META_PARAGRAPH = /(project memory|this (file|document|vault) (is|lives)|read (this|me) first|\bvault\b|you (must|should)\b|^always\b|^never\b|^before (you|changing))/i;

export async function analyzeProject(disc: DiscoveredProject, settings: Settings): Promise<RawProject> {
  const t0 = Date.now();
  const scanErrors: string[] = [];
  const projectId = disc.id;

  let stack: StackResult;
  try {
    stack = detectStack(disc.absPath, settings.excludeDirs);
  } catch (e) {
    stack = { stack: [], type: 'Unknown', typeReason: 'Stack detection failed' };
    scanErrors.push(`Stack detection: ${(e as Error).message}`);
  }
  if (disc.archive) {
    stack.type = 'Archived source snapshot';
    stack.typeReason = `Extracted archive (${disc.markers.join(', ')}); contents: ${stack.stack.join(', ') || 'unknown'}`;
  }

  let git: GitInfo = emptyGit(false);
  let docDates = new Map<string, string>();
  if (disc.isGit) {
    try {
      [git, docDates] = await Promise.all([readGitInfo(disc.absPath), readDocCommitDates(disc.absPath)]);
    } catch (e) {
      git = emptyGit(true, (e as Error).message);
    }
    if (git.error) scanErrors.push(git.error);
  }

  // ---- Documentation
  const excl = lowerSet([...settings.excludeDirs, ...settings.docExcludeDirs]);
  const mdFiles: { abs: string; rel: string; depth: number }[] = [];
  walk(disc.absPath, { maxDepth: 6, excludeDirs: excl, maxEntries: 30000 }, (e) => {
    if (!e.isDir && /\.(md|markdown)$/i.test(e.name) && mdFiles.length < 250) mdFiles.push({ abs: e.abs, rel: e.rel, depth: e.depth });
  });
  mdFiles.sort((a, b) => a.depth - b.depth || a.rel.localeCompare(b.rel));

  const changed = new Map<string, string>();
  for (const f of git.changedFiles) changed.set(f.path.replace(/\\/g, '/').toLowerCase(), f.code);

  const docs: DocFile[] = [];
  const tasks: RawProject['tasks'] = [];
  const milestones: Milestone[] = [];
  const issues: Issue[] = [];
  let documentedStatus: DocumentedStatus | undefined;
  let pausedHint: RawProject['pausedHint'];
  let claimsClean: SourceRef | undefined;
  const firstParas: { rel: string; role: DocRole; depth: number; text: string }[] = [];

  for (const f of mdFiles) {
    const role = docRole(f.rel);
    let st: fs.Stats;
    try {
      st = fs.statSync(f.abs);
    } catch {
      continue;
    }
    const key = f.rel.toLowerCase();
    let gitState: DocFile['gitState'] = disc.isGit ? 'clean' : 'untracked-repo';
    if (disc.isGit) {
      const code = changed.get(key);
      if (code === '??') gitState = 'untracked';
      else if (code) gitState = 'modified';
      else {
        for (const [p, c] of changed) {
          if (c === '??' && p.endsWith('/') && key.startsWith(p)) gitState = 'untracked';
        }
      }
    }
    const doc: DocFile = {
      path: f.rel,
      role,
      lines: 0,
      bytes: st.size,
      modified: st.mtime.toISOString(),
      lastCommitDate: docDates.get(key),
      gitState,
      taskCount: 0,
      issueCount: 0,
      milestoneCount: 0,
      isProgressDoc: false,
    };
    if (st.size > settings.maxDocBytes) {
      doc.skippedReason = `Larger than ${Math.round(settings.maxDocBytes / 1000)} kB`;
      docs.push(doc);
      continue;
    }
    try {
      const { text } = readText(f.abs);
      const ex = extractFromMarkdown(text, { projectId, file: f.rel, role });
      doc.title = ex.title ? stripInline(ex.title).slice(0, 200) : undefined;
      doc.lines = ex.lineCount;
      doc.asOf = ex.asOf;
      // Guides, runbooks and test-case documents describe procedures, not the work plan: only
      // checkboxes and known-issue sections are taken from them.
      const keep = role === 'guide' ? ex.tasks.filter((t) => t.source.kind === 'checkbox') : ex.tasks;
      doc.taskCount = keep.length;
      doc.issueCount = ex.issues.length;
      doc.milestoneCount = role === 'guide' ? 0 : ex.milestones.length;
      doc.isProgressDoc = ['todo', 'roadmap', 'progress', 'changelog'].includes(role) || keep.length > 0 || doc.milestoneCount > 0;
      for (const t of keep) tasks.push({ ...t, projectId });
      if (role !== 'guide') for (const m of ex.milestones) milestones.push({ ...m, projectId });
      for (const i of ex.issues) issues.push({ ...i, projectId });
      if (ex.firstParagraph && !BOILERPLATE.test(ex.firstParagraph) && !META_PARAGRAPH.test(ex.firstParagraph)) firstParas.push({ rel: f.rel, role, depth: f.depth, text: ex.firstParagraph });
      if (ex.documentedStatus && !documentedStatus && role !== 'guide') documentedStatus = ex.documentedStatus;
      if (ex.claimsClean && !claimsClean) claimsClean = ex.claimsClean;
      if (!pausedHint && role !== 'guide') {
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];
          if (/^#{1,3}\s/.test(l) && /\b(paused|on hold|parked|frozen)\b/i.test(l)) {
            pausedHint = { text: stripInline(l.replace(/^#+\s*/, '')), date: findAnyDate(l), source: { file: f.rel, line: i + 1, kind: 'heading' } };
            break;
          }
        }
      }
    } catch (e) {
      doc.skippedReason = `Could not parse: ${(e as Error).message}`;
      scanErrors.push(`${f.rel}: ${(e as Error).message}`);
    }
    docs.push(doc);
  }

  // ---- Description: root README first, then root-level docs, then deeper docs, then manifest.
  const rolePref: DocRole[] = ['readme', 'design', 'progress', 'roadmap', 'other', 'guide', 'todo', 'changelog'];
  firstParas.sort((a, b) => a.depth - b.depth || rolePref.indexOf(a.role) - rolePref.indexOf(b.role) || a.rel.localeCompare(b.rel));
  let description: string | undefined;
  let descriptionSource: string | undefined;
  if (firstParas.length) {
    description = firstParas[0].text;
    descriptionSource = firstParas[0].rel;
  } else if (stack.packageDescription) {
    description = stack.packageDescription;
    descriptionSource = 'package.json';
  }

  // ---- File activity for projects without Git (newest modification time, bounded walk).
  let fileActivity: string | undefined;
  if (!disc.isGit) {
    let newest = 0;
    walk(disc.absPath, { maxDepth: 5, excludeDirs: lowerSet(settings.excludeDirs), maxEntries: 12000 }, (e) => {
      if (e.isDir) return;
      try {
        const m = fs.statSync(e.abs).mtimeMs;
        if (m > newest) newest = m;
      } catch {
        /* ignore */
      }
    });
    if (newest > 0) fileActivity = new Date(newest).toISOString();
  }

  return {
    disc,
    stack,
    git,
    docs,
    tasks,
    milestones,
    issues,
    description,
    descriptionSource,
    documentedStatus,
    pausedHint,
    claimsClean,
    fileActivity,
    scanErrors,
    scanMs: Date.now() - t0,
    scannedAt: new Date().toISOString(),
  };
}
