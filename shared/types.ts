// Shared data model used by both the scanner (server) and the dashboard (client).
// Every field that is derived rather than read is paired with a reason/evidence string,
// so the UI can always explain where a value came from.

export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'blocked' | 'done';
export type Priority = 'critical' | 'high' | 'medium' | 'low' | 'none';
export type ProjectStatus = 'active' | 'on_hold' | 'completed' | 'archived' | 'unknown';
export type HealthStatus = 'healthy' | 'needs_attention' | 'stale' | 'blocked';
export type Severity = 'info' | 'warn' | 'critical';

export const TASK_STATUSES: TaskStatus[] = ['backlog', 'todo', 'in_progress', 'blocked', 'done'];
export const PRIORITIES: Priority[] = ['critical', 'high', 'medium', 'low', 'none'];
export const PROJECT_STATUSES: ProjectStatus[] = ['active', 'on_hold', 'completed', 'archived', 'unknown'];
export const HEALTH_STATUSES: HealthStatus[] = ['healthy', 'needs_attention', 'stale', 'blocked'];

export type SourceKind = 'checkbox' | 'list' | 'table' | 'heading' | 'paragraph';

export interface SourceRef {
  /** Path relative to the project root, forward slashes. */
  file: string;
  /** 1-based line number in the source file. */
  line: number;
  kind: SourceKind;
}

export interface TaskOverride {
  status?: TaskStatus;
  priority?: Priority;
  note?: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  /** Effective status (documentation status unless overridden in the dashboard). */
  status: TaskStatus;
  /** Status as parsed from documentation. */
  docStatus: TaskStatus;
  priority: Priority;
  docPriority: Priority;
  /** Section heading path the task was found under. */
  category?: string;
  milestone?: string;
  source?: SourceRef;
  origin: 'doc' | 'dashboard';
  /** Human-readable explanation of how the status was determined. */
  evidence: string;
  dependencies: string[];
  /** A date written next to the item in the documentation (ISO yyyy-mm-dd). */
  date?: string;
  /** Deadline, only when documented. */
  dueDate?: string;
  /** Document order (lower = earlier). */
  rank: number;
  override?: TaskOverride;
  /** True when the dashboard can write a status change back to the Markdown source (checkbox items). */
  writeback: boolean;
  /** Last time this task changed: override time, doc date, or doc modification time. */
  updatedAt?: string;
}

export interface Milestone {
  id: string;
  projectId: string;
  name: string;
  status: TaskStatus;
  /** 0-100, or null when the documentation gives no basis for a percentage. */
  progress: number | null;
  progressBasis: string;
  detail?: string;
  date?: string;
  source: SourceRef;
  taskIds: string[];
}

export interface Issue {
  id: string;
  projectId: string;
  title: string;
  detail?: string;
  category?: string;
  source: SourceRef;
}

export interface Commit {
  hash: string;
  date: string;
  author: string;
  subject: string;
}

export interface ChangedFile {
  path: string;
  /** Two-letter porcelain status code, e.g. " M", "??", "A ". */
  code: string;
}

export interface BranchInfo {
  name: string;
  date?: string;
  upstream?: string;
}

export interface GitInfo {
  isRepo: boolean;
  branch?: string;
  detached?: boolean;
  upstream?: string;
  /** From the local tracking ref only — no fetch is ever performed. */
  ahead?: number;
  behind?: number;
  lastCommit?: Commit;
  staged: number;
  modified: number;
  deleted: number;
  renamed: number;
  untracked: number;
  conflicted: number;
  changedFiles: ChangedFile[];
  /** Newest modification time among uncommitted files (for "changes left uncommitted for N days"). */
  oldestChangeMtime?: string;
  newestChangeMtime?: string;
  branches: BranchInfo[];
  stashCount: number;
  recentCommits: Commit[];
  /** Commits per ISO week for the last 12 weeks, oldest first. */
  commitWeeks: number[];
  commitsLast30: number;
  error?: string;
}

export type DocRole = 'readme' | 'todo' | 'roadmap' | 'changelog' | 'progress' | 'design' | 'guide' | 'other';

export interface DocFile {
  path: string;
  title?: string;
  role: DocRole;
  lines: number;
  bytes: number;
  modified: string;
  lastCommitDate?: string;
  gitState?: 'clean' | 'modified' | 'untracked' | 'untracked-repo';
  taskCount: number;
  issueCount: number;
  milestoneCount: number;
  /** "Status as of …" / "Date: …" found inside the document. */
  asOf?: string;
  isProgressDoc: boolean;
  skippedReason?: string;
}

export interface HealthIndicator {
  id: string;
  label: string;
  severity: Severity;
  detail: string;
  /** The rule as configured, e.g. "no commits for more than 90 days with open tasks". */
  rule: string;
}

export interface Health {
  status: HealthStatus;
  summary: string;
  indicators: HealthIndicator[];
}

export interface Discrepancy {
  id: string;
  kind: string;
  severity: Severity;
  message: string;
  source?: SourceRef;
}

export interface TaskCounts {
  total: number;
  done: number;
  in_progress: number;
  todo: number;
  backlog: number;
  blocked: number;
}

export interface DocumentedStatus {
  text: string;
  source: SourceRef;
}

export interface Project {
  id: string;
  name: string;
  relPath: string;
  group?: string;
  description?: string;
  descriptionSource?: string;
  type: string;
  typeReason: string;
  stack: string[];
  status: ProjectStatus;
  statusReason: string;
  statusOverridden: boolean;
  documentedStatus?: DocumentedStatus;
  priority: Priority;
  priorityReason: string;
  git: GitInfo;
  lastActivity?: string;
  lastActivitySource: 'git' | 'files' | 'none';
  docs: DocFile[];
  tasks: Task[];
  milestones: Milestone[];
  issues: Issue[];
  counts: TaskCounts;
  /** Percentage of documented tasks that are done, or null when there are no tasks. */
  progress: number | null;
  nextTaskIds: string[];
  health: Health;
  discrepancies: Discrepancy[];
  notes: string[];
  scanErrors: string[];
  scanMs: number;
  hidden: boolean;
}

export interface SkippedFolder {
  path: string;
  reason: string;
}

export type ActivityKind = 'commit' | 'doc' | 'task_done' | 'dashboard' | 'scan';

export interface ActivityEvent {
  id: string;
  date: string;
  kind: ActivityKind;
  projectId?: string;
  title: string;
  detail?: string;
}

export interface Snapshot {
  version: number;
  generatedAt: string;
  durationMs: number;
  rootDir: string;
  projects: Project[];
  skipped: SkippedFolder[];
  activity: ActivityEvent[];
  errors: string[];
}

export interface Thresholds {
  /** A project with activity inside this window is Active. */
  activeDays: number;
  /** No activity for longer than this → Archived (unless overridden). */
  archiveDays: number;
  /** Open tasks + no activity for longer than this → Stale. */
  staleDays: number;
  /** Informational flag when no commits for longer than this. */
  noCommitDays: number;
  /** Progress docs older than the latest commit by more than this → stale docs. */
  docLagDays: number;
  /** Open tasks at or above this count → large backlog. */
  backlogThreshold: number;
  /** Uncommitted changes older than this → flagged. */
  uncommittedDays: number;
}

export interface ProjectOverride {
  status?: ProjectStatus;
  priority?: Priority;
  hidden?: boolean;
  note?: string;
}

export interface Settings {
  rootDir: string;
  scanDepth: number;
  excludeDirs: string[];
  docExcludeDirs: string[];
  excludeProjects: string[];
  maxDocBytes: number;
  autoRefreshMinutes: number;
  thresholds: Thresholds;
  projectOverrides: Record<string, ProjectOverride>;
  usage: UsageSettings;
}

/** Where token usage is read from. A separate, read-only source outside the projects root. */
export interface UsageSettings {
  enabled: boolean;
  /** Claude Code's session transcripts folder (default ~/.claude/projects). */
  transcriptsDir: string;
}

export interface TokenCounts {
  /** Uncached input tokens. */
  input: number;
  /** Input written to the prompt cache. */
  cacheWrite: number;
  /** Input served from the prompt cache (context reused from earlier turns). */
  cacheRead: number;
  output: number;
  total: number;
  /** Estimated USD at Anthropic API list prices, for calls whose model has a known price. */
  cost: number;
  /** API calls whose model has no known price; they are left out of `cost`. */
  unpricedCalls: number;
}

/** Estimated USD split by what was paid for. */
export interface CostParts {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  /** Web searches. */
  other: number;
}

export interface ModelUsage extends TokenCounts {
  model: string;
  calls: number;
}

export interface SessionUsage extends TokenCounts {
  id: string;
  title?: string;
  calls: number;
  firstAt: string;
  lastAt: string;
  models: string[];
}

/** Token usage for one project, or for one folder that could not be tied to a project. */
export interface UsageBucket extends TokenCounts {
  key: string;
  projectId?: string;
  label: string;
  /** Set when usage could not be tied to a project, saying why. */
  reason?: string;
  calls: number;
  sessions: number;
  firstAt?: string;
  lastAt?: string;
  /** Total tokens per week, oldest first; aligned with UsageReport.weekStarts. */
  weeks: number[];
  /** Estimated USD per week, aligned the same way. */
  costWeeks: number[];
  costParts: CostParts;
  models: ModelUsage[];
  sessionList: SessionUsage[];
}

export interface UsageReport {
  enabled: boolean;
  source: string;
  found: boolean;
  files: number;
  generatedAt: string;
  durationMs: number;
  weekStarts: string[];
  totals: UsageBucket;
  /** Projects first (largest total first), then usage outside any tracked project. */
  buckets: UsageBucket[];
  /** Where the prices behind every `cost` come from. */
  pricing: { asOf: string; source: string; unpricedModels: string[] };
  error?: string;
}

export interface LocalTask {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  category?: string;
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WritebackPreview {
  taskId: string;
  file: string;
  line: number;
  before: string;
  after: string;
  fileHash: string;
  supported: boolean;
  reason?: string;
}

export interface MetaInfo {
  version: number;
  generatedAt?: string;
  scanning: boolean;
  lastError?: string;
  autoRefreshMinutes: number;
  nextScanAt?: string;
}
