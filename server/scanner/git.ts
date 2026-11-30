// Read-only Git integration.
//
// Safety rules:
//  * Only an allow-list of read-only subcommands can run (status, log, rev-parse, for-each-ref,
//    stash list). Arguments are fixed in code; nothing from documentation or the request is
//    ever passed to git.
//  * No shell is involved (execFile with an argument array).
//  * GIT_OPTIONAL_LOCKS=0 stops `git status` from refreshing/writing the index.
//  * core.fsmonitor is disabled per invocation, because a scanned repository's own config is
//    untrusted input and could otherwise name a program for `git status` to run. None of the
//    allowed subcommands run hooks, pagers (forced to `cat`) or external diff tools.
//  * No network: nothing fetches; ahead/behind comes from the local tracking ref.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { BranchInfo, ChangedFile, Commit, GitInfo } from '../../shared/types.ts';

const ALLOWED = new Set(['status', 'log', 'rev-parse', 'for-each-ref', 'stash']);
const FORBIDDEN_ARG = /^--(output|exec|upload-pack|receive-pack|git-dir|work-tree|config-env|ext-diff|textconv)/i;
const SAFE_CONFIG = [
  '-c', 'core.fsmonitor=false',
  '-c', 'core.quotePath=false',
  '-c', 'color.ui=false',
  '-c', 'core.pager=cat',
  '-c', 'log.showSignature=false',
];

const SEP = '\x1f';
const REC = '\x1e';

export class GitError extends Error {}

export function gitAvailable(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', ['--version'], { timeout: 5000, windowsHide: true }, (err, out) => resolve(err ? null : out.trim()));
  });
}

export function runGit(cwd: string, args: string[], timeoutMs = 20000): Promise<string> {
  if (!ALLOWED.has(args[0])) return Promise.reject(new GitError(`git ${args[0]} is not allowed`));
  if (args[0] === 'stash' && args[1] !== 'list') return Promise.reject(new GitError('Only "git stash list" is allowed'));
  if (args.some((a) => FORBIDDEN_ARG.test(a))) return Promise.reject(new GitError('Forbidden git argument'));
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...SAFE_CONFIG, ...args],
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: '0',
          GIT_TERMINAL_PROMPT: '0',
          GIT_PAGER: 'cat',
          LC_ALL: 'C',
        },
      },
      (err, stdout, stderr) => {
        if (err) reject(new GitError((stderr || err.message).trim().split('\n').slice(0, 3).join(' ')));
        else resolve(stdout);
      },
    );
  });
}

export function emptyGit(isRepo = false, error?: string): GitInfo {
  return {
    isRepo,
    staged: 0,
    modified: 0,
    deleted: 0,
    renamed: 0,
    untracked: 0,
    conflicted: 0,
    changedFiles: [],
    branches: [],
    stashCount: 0,
    recentCommits: [],
    commitWeeks: new Array(12).fill(0),
    commitsLast30: 0,
    error,
  };
}

/** Parse `git status --porcelain=v1 -b` output. Exported for tests. */
export function parseStatus(out: string): Pick<GitInfo, 'branch' | 'detached' | 'upstream' | 'ahead' | 'behind' | 'staged' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflicted' | 'changedFiles'> {
  const res = {
    branch: undefined as string | undefined,
    detached: false,
    upstream: undefined as string | undefined,
    ahead: undefined as number | undefined,
    behind: undefined as number | undefined,
    staged: 0,
    modified: 0,
    deleted: 0,
    renamed: 0,
    untracked: 0,
    conflicted: 0,
    changedFiles: [] as ChangedFile[],
  };
  for (const line of out.split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith('## ')) {
      const h = line.slice(3);
      if (h.startsWith('HEAD (no branch)')) {
        res.detached = true;
        res.branch = 'HEAD (detached)';
        continue;
      }
      const noCommits = h.match(/^No commits yet on (.+)$/);
      if (noCommits) {
        res.branch = noCommits[1];
        continue;
      }
      const m = h.match(/^(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/);
      if (m) {
        res.branch = m[1];
        res.upstream = m[2];
        if (m[2]) {
          res.ahead = 0;
          res.behind = 0;
        }
        if (m[3]) {
          const a = m[3].match(/ahead (\d+)/);
          const b = m[3].match(/behind (\d+)/);
          if (a) res.ahead = Number(a[1]);
          if (b) res.behind = Number(b[1]);
          if (/gone/.test(m[3])) res.upstream = `${m[2]} (gone)`;
        }
      }
      continue;
    }
    const code = line.slice(0, 2);
    let file = line.slice(3);
    if (file.includes(' -> ')) file = file.split(' -> ')[1];
    file = file.replace(/^"|"$/g, '');
    if (code === '??') res.untracked++;
    else if (/U|AA|DD/.test(code)) res.conflicted++;
    else {
      const [x, y] = [code[0], code[1]];
      if (x !== ' ' && x !== '?') res.staged++;
      if (x === 'R' || y === 'R') res.renamed++;
      if (x === 'D' || y === 'D') res.deleted++;
      else if (y === 'M' || y === 'T' || (x === 'M' && y === ' ')) res.modified++;
    }
    if (res.changedFiles.length < 200) res.changedFiles.push({ path: file, code });
  }
  return res;
}

function parseCommits(out: string): Commit[] {
  return out
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [hash, date, author, ...subject] = l.split(SEP);
      return { hash, date, author, subject: subject.join(SEP) };
    })
    .filter((c) => c.hash && c.date);
}

function weekBuckets(dates: string[], now = Date.now()): number[] {
  const weeks = new Array(12).fill(0);
  const WEEK = 7 * 86400_000;
  for (const d of dates) {
    const t = Date.parse(d);
    if (!Number.isFinite(t)) continue;
    const idx = Math.floor((now - t) / WEEK);
    if (idx >= 0 && idx < 12) weeks[11 - idx]++;
  }
  return weeks;
}

export async function readGitInfo(repoDir: string): Promise<GitInfo> {
  if (!fs.existsSync(path.join(repoDir, '.git'))) return emptyGit(false);
  const info = emptyGit(true);
  try {
    const status = await runGit(repoDir, ['status', '--porcelain=v1', '-b', '--untracked-files=normal']);
    Object.assign(info, parseStatus(status));
  } catch (e) {
    info.error = `git status failed: ${(e as Error).message}`;
    return info;
  }

  const since = new Date(Date.now() - 84 * 86400_000).toISOString();
  const [log, weeks, refs, stash] = await Promise.allSettled([
    runGit(repoDir, ['log', '-n', '30', `--format=%H${SEP}%cI${SEP}%an${SEP}%s`]),
    runGit(repoDir, ['log', '--branches', `--since=${since}`, '--format=%cI']),
    runGit(repoDir, ['for-each-ref', 'refs/heads', '--sort=-committerdate', '--count=60', `--format=%(refname:short)${SEP}%(committerdate:iso-strict)${SEP}%(upstream:short)`]),
    runGit(repoDir, ['stash', 'list', '--format=%gd']),
  ]);
  if (log.status === 'fulfilled') {
    info.recentCommits = parseCommits(log.value);
    info.lastCommit = info.recentCommits[0];
  }
  if (weeks.status === 'fulfilled') {
    const dates = weeks.value.split('\n').map((s) => s.trim()).filter(Boolean);
    info.commitWeeks = weekBuckets(dates);
    const cutoff = Date.now() - 30 * 86400_000;
    info.commitsLast30 = dates.filter((d) => Date.parse(d) >= cutoff).length;
  }
  if (refs.status === 'fulfilled') {
    info.branches = refs.value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l): BranchInfo => {
        const [name, date, upstream] = l.split(SEP);
        return { name, date: date || undefined, upstream: upstream || undefined };
      });
  }
  if (stash.status === 'fulfilled') info.stashCount = stash.value.split('\n').filter((l) => l.trim()).length;

  // Modification times of uncommitted files (how long have changes been sitting there?).
  let oldest = Infinity;
  let newest = 0;
  for (const f of info.changedFiles.slice(0, 200)) {
    try {
      const abs = path.join(repoDir, f.path);
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink()) continue;
      const t = st.mtimeMs;
      if (t < oldest) oldest = t;
      if (t > newest) newest = t;
    } catch {
      /* deleted files have no mtime */
    }
  }
  if (Number.isFinite(oldest)) info.oldestChangeMtime = new Date(oldest).toISOString();
  if (newest > 0) info.newestChangeMtime = new Date(newest).toISOString();
  return info;
}

/** Last commit date of every Markdown file in the repository (one git call). */
export async function readDocCommitDates(repoDir: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const out = await runGit(repoDir, ['log', '-n', '600', `--format=${REC}%cI`, '--name-only', '--', ':(icase)*.md', ':(icase)*.markdown'], 30000);
    let date = '';
    for (const raw of out.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith(REC)) {
        date = line.slice(1);
        continue;
      }
      const key = line.replace(/\\/g, '/').toLowerCase();
      if (date && !map.has(key)) map.set(key, date);
    }
  } catch {
    /* a repo with no commits, or git missing */
  }
  return map;
}
