// Applies dashboard state to a raw scan and derives status, priority, progress, health and
// documentation/Git discrepancies. Every derived value carries a human-readable reason.

import type {
  Discrepancy,
  Health,
  HealthIndicator,
  HealthStatus,
  Milestone,
  Priority,
  Project,
  ProjectStatus,
  Settings,
  Task,
  TaskCounts,
  TaskStatus,
} from '../../shared/types.ts';
import type { RawProject } from './analyze.ts';
import type { DashboardState } from '../state.ts';

const DAY = 86400_000;
export const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3, none: 4 };
const NEXT_STATUS_RANK: Record<TaskStatus, number> = { in_progress: 0, todo: 1, backlog: 2, blocked: 3, done: 9 };

export function daysBetween(a: string | number, b: string | number): number {
  const ta = typeof a === 'number' ? a : Date.parse(a);
  const tb = typeof b === 'number' ? b : Date.parse(b);
  return Math.floor((tb - ta) / DAY);
}

function maxDate(...ds: (string | undefined)[]): string | undefined {
  let best: string | undefined;
  let bt = -Infinity;
  for (const d of ds) {
    if (!d) continue;
    const t = Date.parse(d);
    if (Number.isFinite(t) && t > bt && t <= Date.now() + DAY) {
      bt = t;
      best = d;
    }
  }
  return best;
}

export function isOpen(s: TaskStatus): boolean {
  return s !== 'done';
}

export function finalizeProject(raw: RawProject, state: DashboardState, settings: Settings, now = Date.now()): Project {
  const T = settings.thresholds;
  const id = raw.disc.id;
  const ov = settings.projectOverrides[id] ?? {};
  const docByPath = new Map(raw.docs.map((d) => [d.path, d]));

  // ---- Tasks (documentation + overrides + dashboard tasks)
  const tasks: Task[] = raw.tasks.map((t) => {
    const o = state.taskOverrides[t.id];
    const d = docByPath.get(t.source.file);
    return {
      id: t.id,
      projectId: id,
      title: t.title,
      description: t.description,
      status: o?.status ?? t.status,
      docStatus: t.status,
      priority: o?.priority ?? t.priority,
      docPriority: t.priority,
      category: t.category,
      milestone: t.milestone,
      source: t.source,
      origin: 'doc',
      evidence: t.evidence,
      dependencies: t.dependencies,
      date: t.date,
      dueDate: t.dueDate,
      rank: t.rank,
      override: o ? { status: o.status, priority: o.priority, note: o.note, updatedAt: o.updatedAt } : undefined,
      writeback: t.writeback,
      updatedAt: maxDate(o?.updatedAt, t.date, d?.lastCommitDate ?? d?.modified),
    };
  });
  for (const lt of state.localTasks.filter((x) => x.projectId === id)) {
    tasks.push({
      id: lt.id,
      projectId: id,
      title: lt.title,
      description: lt.description,
      status: lt.status,
      docStatus: lt.status,
      priority: lt.priority,
      docPriority: lt.priority,
      category: lt.category ?? 'Added in dashboard',
      origin: 'dashboard',
      evidence: 'Created in the dashboard (stored locally, not in project docs)',
      dependencies: [],
      dueDate: lt.dueDate,
      rank: 100000 + tasks.length,
      writeback: false,
      updatedAt: lt.updatedAt,
    });
  }

  const counts: TaskCounts = { total: tasks.length, done: 0, in_progress: 0, todo: 0, backlog: 0, blocked: 0 };
  for (const t of tasks) counts[t.status]++;
  const open = counts.total - counts.done;
  const progress = counts.total ? Math.round((counts.done / counts.total) * 100) : null;

  // ---- Next tasks: in progress → to do → backlog; documented priority; newest doc; doc order.
  const docTime = (t: Task) => {
    if (!t.source) return now;
    const d = docByPath.get(t.source.file);
    return Date.parse(d?.lastCommitDate ?? d?.modified ?? '') || 0;
  };
  const nextTaskIds = tasks
    .filter((t) => t.status !== 'done' && t.status !== 'blocked')
    .sort(
      (a, b) =>
        NEXT_STATUS_RANK[a.status] - NEXT_STATUS_RANK[b.status] ||
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        docTime(b) - docTime(a) ||
        a.rank - b.rank,
    )
    .slice(0, 8)
    .map((t) => t.id);

  // ---- Milestones: progress from linked tasks when there are any.
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const milestones: Milestone[] = raw.milestones.map((m) => {
    const linked = m.taskIds.map((tid) => taskById.get(tid)).filter((t): t is Task => !!t);
    if (!linked.length) return m;
    const done = linked.filter((t) => t.status === 'done').length;
    return {
      ...m,
      progress: Math.round((done / linked.length) * 100),
      progressBasis: `${done} of ${linked.length} linked tasks done`,
      status: done === linked.length ? 'done' : m.status === 'done' ? 'in_progress' : m.status,
    };
  });

  // ---- Last activity
  const git = raw.git;
  let lastActivity: string | undefined;
  let lastActivitySource: Project['lastActivitySource'] = 'none';
  if (git.isRepo && (git.lastCommit || git.branches.length)) {
    lastActivity = maxDate(git.lastCommit?.date, git.branches[0]?.date, git.newestChangeMtime);
    lastActivitySource = 'git';
  } else if (raw.fileActivity) {
    lastActivity = raw.fileActivity;
    lastActivitySource = 'files';
  }
  const daysIdle = lastActivity ? daysBetween(lastActivity, now) : undefined;

  // ---- Project status
  let status: ProjectStatus;
  let statusReason: string;
  const docStatusText = raw.documentedStatus?.text ?? '';
  if (ov.status) {
    status = ov.status;
    statusReason = 'Set manually in the dashboard';
  } else if (daysIdle === undefined) {
    status = 'unknown';
    statusReason = 'No Git history and no file dates to judge activity';
  } else if (/\b(complete|completed|finished|done|delivered)\b/i.test(docStatusText) && open === 0) {
    status = 'completed';
    statusReason = `Documentation says "${docStatusText}" and no open tasks remain`;
  } else if (counts.total > 0 && open === 0 && daysIdle > T.activeDays) {
    status = 'completed';
    statusReason = `All ${counts.total} documented tasks are done and no activity for ${daysIdle} days`;
  } else if (daysIdle <= T.activeDays) {
    status = 'active';
    statusReason = `Last activity ${daysIdle} day(s) ago (Active threshold: ${T.activeDays} days)`;
  } else if (daysIdle <= T.archiveDays) {
    status = 'on_hold';
    statusReason = `No activity for ${daysIdle} days (more than ${T.activeDays}); derived, not documented`;
  } else {
    status = 'archived';
    statusReason = `No activity for ${daysIdle} days (more than ${T.archiveDays})`;
  }

  // ---- Priority
  let priority: Priority = 'none';
  let priorityReason = 'Not set — no documented priorities on open tasks';
  if (ov.priority) {
    priority = ov.priority;
    priorityReason = 'Set manually in the dashboard';
  } else {
    const openTasks = tasks.filter((t) => t.status !== 'done' && t.priority !== 'none');
    if (openTasks.length) {
      const top = openTasks.reduce((a, b) => (PRIORITY_RANK[b.priority] < PRIORITY_RANK[a.priority] ? b : a));
      priority = top.priority;
      const n = openTasks.filter((t) => t.priority === top.priority).length;
      priorityReason = `Highest documented priority among open tasks (${n} × ${top.priority})`;
    }
  }

  // ---- Discrepancies between documentation and Git
  const discrepancies: Discrepancy[] = [];
  const progressDocs = raw.docs.filter((d) => d.isProgressDoc && !d.skippedReason);
  const docDate = (d: (typeof raw.docs)[number]) => d.lastCommitDate ?? d.modified;
  const newestDoc = progressDocs.reduce<(typeof raw.docs)[number] | undefined>((a, d) => (!a || Date.parse(docDate(d)) > Date.parse(docDate(a)) ? d : a), undefined);
  if (git.lastCommit && newestDoc) {
    const lag = daysBetween(docDate(newestDoc), git.lastCommit.date);
    if (lag > T.docLagDays) {
      discrepancies.push({
        id: 'docs_lag_code',
        kind: 'Stale progress docs',
        severity: 'warn',
        message: `The latest commit (${git.lastCommit.date.slice(0, 10)}) is ${lag} days newer than the newest progress document (${newestDoc.path}, ${docDate(newestDoc).slice(0, 10)}).`,
        source: { file: newestDoc.path, line: 1, kind: 'heading' },
      });
    }
  }
  for (const d of raw.docs) {
    if (d.asOf && git.lastCommit && d.isProgressDoc) {
      const lag = daysBetween(d.asOf, git.lastCommit.date);
      if (lag > T.docLagDays) {
        discrepancies.push({
          id: `as_of:${d.path}`,
          kind: 'Dated status is old',
          severity: 'info',
          message: `${d.path} reports status "as of ${d.asOf}", ${lag} days before the latest commit.`,
          source: { file: d.path, line: 1, kind: 'heading' },
        });
      }
    }
  }
  const dirtyDocs = raw.docs.filter((d) => d.gitState === 'modified' || d.gitState === 'untracked');
  if (dirtyDocs.length) {
    discrepancies.push({
      id: 'docs_uncommitted',
      kind: 'Docs not committed',
      severity: 'info',
      message: `${dirtyDocs.length} documentation file(s) differ from Git: ${dirtyDocs.slice(0, 4).map((d) => `${d.path} (${d.gitState})`).join(', ')}${dirtyDocs.length > 4 ? '…' : ''}.`,
    });
  }
  const dirtyCount = git.staged + git.modified + git.deleted + git.untracked + git.conflicted;
  if (raw.claimsClean && dirtyCount > 0) {
    discrepancies.push({
      id: 'claims_clean',
      kind: 'Docs say clean, Git disagrees',
      severity: 'warn',
      message: `${raw.claimsClean.file} says nothing is uncommitted, but Git reports ${dirtyCount} changed or untracked path(s).`,
      source: raw.claimsClean,
    });
  }
  if (raw.pausedHint && git.lastCommit) {
    const pd = raw.pausedHint.date;
    const after = pd ? git.recentCommits.filter((c) => c.date.slice(0, 10) > pd).length : 0;
    if (pd && after > 0) {
      discrepancies.push({
        id: 'paused_but_active',
        kind: 'Documented as paused',
        severity: 'info',
        message: `${raw.pausedHint.source.file} says "${raw.pausedHint.text}", but ${after}${after >= 30 ? '+' : ''} commit(s) were made after ${pd}.`,
        source: raw.pausedHint.source,
      });
    }
  }
  if (counts.total > 0 && open === 0 && git.commitsLast30 > 0) {
    discrepancies.push({
      id: 'all_done_but_active',
      kind: 'Work not in docs',
      severity: 'info',
      message: `Every documented task is done, yet there were ${git.commitsLast30} commit(s) in the last 30 days — current work may be undocumented.`,
    });
  }
  if ((git.ahead ?? 0) > 0) {
    discrepancies.push({
      id: 'unpushed',
      kind: 'Unpushed commits',
      severity: 'info',
      message: `${git.ahead} local commit(s) not on ${git.upstream} (according to the local tracking ref; no fetch performed).`,
    });
  }

  // ---- Health
  const indicators: HealthIndicator[] = [];
  const intentionallyInactive = ov.status === 'on_hold' || ov.status === 'archived' || ov.status === 'completed' || status === 'archived' || status === 'completed';
  const soft = (sev: 'warn' | 'info') => (intentionallyInactive ? 'info' : sev);

  if (counts.blocked > 0) {
    indicators.push({
      id: 'blocked',
      label: 'Unresolved blockers',
      severity: 'critical',
      detail: `${counts.blocked} open task(s) are documented as blocked or waiting on others.`,
      rule: 'Any task with status Blocked',
    });
  }
  if (open > 0 && daysIdle !== undefined && daysIdle > T.staleDays && !intentionallyInactive) {
    indicators.push({
      id: 'stale',
      label: 'Open work has gone quiet',
      severity: 'warn',
      detail: `${open} open task(s) and no activity for ${daysIdle} days.`,
      rule: `Open tasks and no activity for more than ${T.staleDays} days (not applied to projects marked On hold / Archived / Completed)`,
    });
  }
  if (git.isRepo && git.lastCommit) {
    const dc = daysBetween(git.lastCommit.date, now);
    if (dc > T.noCommitDays) {
      indicators.push({
        id: 'no_recent_commits',
        label: 'No recent commits',
        severity: 'info',
        detail: `Last commit ${dc} days ago. Informational only — inactivity alone never makes a project unhealthy.`,
        rule: `No commit for more than ${T.noCommitDays} days`,
      });
    }
  }
  if (open >= T.backlogThreshold) {
    indicators.push({
      id: 'large_backlog',
      label: 'Large backlog',
      severity: soft('warn'),
      detail: `${open} open tasks (${counts.todo} to do, ${counts.backlog} backlog, ${counts.in_progress} in progress, ${counts.blocked} blocked).`,
      rule: `${T.backlogThreshold} or more open tasks`,
    });
  }
  if (open === 0 && status === 'active') {
    indicators.push({
      id: 'no_next_step',
      label: 'No documented next step',
      severity: 'warn',
      detail: counts.total ? 'All documented tasks are done but the project is still active.' : 'No task list, TODO or roadmap items were found in the documentation.',
      rule: 'Active project with no open tasks in its docs',
    });
  }
  const readme = raw.docs.find((d) => d.role === 'readme' && !d.path.includes('/'));
  if (!readme) {
    indicators.push({ id: 'no_readme', label: 'No README', severity: soft('warn'), detail: 'There is no README at the project root.', rule: 'A README.md must exist at the project root' });
  } else if (readme.lines < 5) {
    indicators.push({ id: 'thin_readme', label: 'README is minimal', severity: soft('warn'), detail: `${readme.path} has only ${readme.lines} line(s).`, rule: 'Root README with fewer than 5 lines' });
  }
  if (!raw.description) {
    indicators.push({ id: 'no_description', label: 'No description', severity: 'info', detail: 'No documentation paragraph or manifest describes the project.', rule: 'No description could be extracted' });
  }
  const lag = discrepancies.find((d) => d.id === 'docs_lag_code');
  if (lag) {
    indicators.push({ id: 'stale_docs', label: 'Stale progress docs', severity: soft('warn'), detail: lag.message, rule: `Newest progress doc more than ${T.docLagDays} days older than the latest commit` });
  }
  if (dirtyCount > 0) {
    const age = git.oldestChangeMtime ? daysBetween(git.oldestChangeMtime, now) : 0;
    const old = age > T.uncommittedDays;
    indicators.push({
      id: 'active_changes',
      label: old ? 'Uncommitted changes are ageing' : 'Active Git changes',
      severity: old ? soft('warn') : 'info',
      detail: `${dirtyCount} changed/untracked path(s)${git.oldestChangeMtime ? `; oldest modified ${age} day(s) ago` : ''}.`,
      rule: `Uncommitted changes (warning when older than ${T.uncommittedDays} days)`,
    });
  }
  if (git.error) {
    indicators.push({ id: 'git_error', label: 'Git could not be read', severity: 'warn', detail: git.error, rule: 'Git command failed' });
  }

  let hs: HealthStatus = 'healthy';
  if (indicators.some((i) => i.id === 'blocked')) hs = 'blocked';
  else if (indicators.some((i) => i.id === 'stale')) hs = 'stale';
  else if (indicators.some((i) => i.severity === 'warn' || i.severity === 'critical')) hs = 'needs_attention';
  const warnings = indicators.filter((i) => i.severity !== 'info');
  const health: Health = {
    status: hs,
    summary: warnings.length ? warnings.map((i) => i.label).join(' · ') : 'No warning rules triggered',
    indicators,
  };

  const notes = [...raw.disc.notes];
  if (raw.disc.markers.length) notes.push(`Detected by: ${raw.disc.markers.join(', ')}`);

  return {
    id,
    name: raw.disc.name,
    relPath: raw.disc.relPath,
    group: raw.disc.group,
    description: raw.description,
    descriptionSource: raw.descriptionSource,
    type: raw.stack.type,
    typeReason: raw.stack.typeReason,
    stack: raw.stack.stack,
    status,
    statusReason,
    statusOverridden: !!ov.status,
    documentedStatus: raw.documentedStatus,
    priority,
    priorityReason,
    git,
    lastActivity,
    lastActivitySource,
    docs: raw.docs,
    tasks,
    milestones,
    issues: raw.issues,
    counts,
    progress,
    nextTaskIds,
    health,
    discrepancies,
    notes,
    scanErrors: raw.scanErrors,
    scanMs: raw.scanMs,
    hidden: !!ov.hidden,
  };
}
