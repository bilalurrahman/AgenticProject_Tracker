// Turns parsed Markdown into tasks, milestones, issues and status hints.
//
// Every rule here is a heuristic over *written* documentation. The guiding principle is
// "never invent": an item becomes a task only when the document marks it as one (checkbox,
// a task-like section heading, a status column, an ID referenced as done…), and every task
// carries an `evidence` string saying exactly which rule produced its status.

import crypto from 'node:crypto';
import type { Issue, Milestone, Priority, SourceRef, TaskStatus, DocRole, DocumentedStatus } from '../../shared/types.ts';
import {
  parseMarkdown,
  stripInline,
  findAnyDate,
  findDate,
  type HeadingBlock,
  type ListItemBlock,
  type ParagraphBlock,
  type TableBlock,
} from './markdown.ts';

export type SectionKind = 'done' | 'in_progress' | 'blocked' | 'todo' | 'backlog' | 'issues' | 'milestones' | 'skip' | 'neutral';

export interface RawTask {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  category?: string;
  milestone?: string;
  source: SourceRef;
  evidence: string;
  dependencies: string[];
  date?: string;
  dueDate?: string;
  rank: number;
  writeback: boolean;
}

export interface ExtractResult {
  title?: string;
  lineCount: number;
  tasks: RawTask[];
  milestones: Omit<Milestone, 'projectId'>[];
  issues: Omit<Issue, 'projectId'>[];
  asOf?: string;
  documentedStatus?: DocumentedStatus;
  claimsClean?: SourceRef;
  /** First meaningful paragraph — used as a project description candidate. */
  firstParagraph?: string;
}

// ---------------------------------------------------------------------------------------------
// Section classification
// ---------------------------------------------------------------------------------------------

/** Ordered: the first matching rule decides the section kind. Exported for the Settings page. */
export const SECTION_RULES: { kind: SectionKind; re: RegExp; label: string; examples: string }[] = [
  {
    kind: 'skip',
    re: /\b(deliberate(ly)?\s+(omissions?|not\b)|out of scope|non-?goals?|won'?t (do|fix)|not planned|how to read|glossary|terminology)|^(verified|verification)\b/i,
    label: 'Ignored',
    examples: 'Deliberate omissions · Out of scope · Non-goals · Verified · Glossary',
  },
  {
    kind: 'issues',
    re: /\b(known\s+(gaps?|issues?|limitations?|bugs?|problems?|risks?|defects?)|limitations?|caveats?|gotchas?|open questions?|technical debt|tech debt)\b/i,
    label: 'Known issues',
    examples: 'Known gaps · Known issues · Limitations · Gotchas · Open questions · Tech debt',
  },
  {
    kind: 'blocked',
    re: /\b(blocked|blockers?|awaiting|waiting (on|for)|for the client|from the client|on hold)\b/i,
    label: 'Blocked',
    examples: 'Blocked · Blockers · Waiting on … · Open items for the client · On hold',
  },
  {
    kind: 'in_progress',
    re: /\b(in[- ]progress|wip|work in progress|ongoing|underway|currently working|current (sprint|focus|work))\b/i,
    label: 'In progress',
    examples: 'In progress · WIP · Ongoing · Current sprint',
  },
  {
    kind: 'done',
    re: /^(✅\s*)?(done|completed?|finished|shipped|delivered|resolved|fixed|accomplished)\s*($|[—–:(-]|\s+(items?|tasks?|work|features?|so far|recently|in\b))|\((done|completed?)\b[^)]*\)|\bwhat('s| is)? (already )?(done|complete)\b|\bwhat already (works|complies|exists)\b/i,
    label: 'Done',
    examples: 'Done · Done — <title> · Completed tasks · (done in this build) · … COMPLETE',
  },
  {
    kind: 'todo',
    re: /\b(to-?dos?|next steps?|next up|up next|remaining|what('s| is)( actually| still)? (left|outstanding|not done|missing)|left to do|action items?|before (first |the first )?(deploy(ment)?|release|launch|go-live)|pending|outstanding|still (to do|needs?|missing|open|not done)|needs? confirming|current priorit(y|ies)|priority order)\b|^(next|tasks?|task list|open tasks)\s*$/i,
    label: 'To do',
    examples: 'TODO · Next steps · Remaining · What is left · Before first deployment · Pending · Current priority order',
  },
  {
    kind: 'backlog',
    re: /\b(backlog|not (yet )?built|not built yet|not (yet )?started|not covered|not implemented|future work|later|ideas?|wishlist|nice[- ]to[- ]have|deferred|planned( work| features)?|roadmap|improvements?|follow[- ]?up (work|tasks?|items?|actions?))\b|^(open|open items?|follow[- ]?ups?)\s*$|^future\b/i,
    label: 'Backlog',
    examples: 'Backlog · What is not built yet · Deferred · Roadmap · Ideas · Open · Follow-ups',
  },
];

const MILESTONE_HEAD = /^(\d+[.)]?\s*)?(milestones?|phases?|phase table|releases?|sprints?|roadmap phases)\b|milestones\s*$/i;
const MILESTONE_NAME = /^(m\d+|phase\s*\d+|milestone\s*\d+|sprint\s*\d+|release\s*\d|v\d+(\.\d+)*)\b/i;
const GROUPING_HEAD = /^(p[0-4]\b|tier\s*\d|priority|(m\d+|phase\s*\d+|milestone\s*\d+|sprint\s*\d+|v\d+(\.\d+)*)\b)/i;
const SELF_TASK = /^(✅\s*)?(done|completed?|finished|shipped|fixed|resolved)\s*[—–:-]\s*(.+)$/i;
const SELF_TASK_PAREN = /^(.+?)\s*\((in[- ]progress|wip|blocked|on hold)\b[^)]*\)\s*$/i;

interface HeadingInfo {
  level: number;
  text: string;
  line: number;
  kind: SectionKind;
  pseudo: boolean;
  selfTask?: { title: string; status: TaskStatus; index: number };
  priority?: Priority;
  date?: string;
  milestoneName?: string;
  /** May this heading inherit its ancestors' section kind? */
  inherits: boolean;
  /** Has the section seen a plain (non bold-led) paragraph yet? */
  sawProse: boolean;
  /** Has a pseudo heading's list/table already been consumed? */
  consumed: boolean;
}

export function classifyHeading(text: string): SectionKind {
  const t = stripInline(text);
  if (MILESTONE_HEAD.test(t)) return 'milestones';
  for (const r of SECTION_RULES) if (r.re.test(t)) return r.kind;
  return 'neutral';
}

// ---------------------------------------------------------------------------------------------
// Status / priority keyword detection
// ---------------------------------------------------------------------------------------------

const KIND_TO_STATUS: Partial<Record<SectionKind, TaskStatus>> = {
  done: 'done',
  in_progress: 'in_progress',
  blocked: 'blocked',
  todo: 'todo',
  backlog: 'backlog',
};

/** Status keywords for table status cells. Only the lead of a cell is inspected. */
export function statusFromCell(cell: string): { status: TaskStatus; word: string } | null {
  const raw = cell.trim();
  const lead = stripInline(raw).slice(0, 48);
  const frac = lead.match(/\b(\d+)\s+of\s+(\d+)\b/);
  if (frac) {
    const [n, m] = [Number(frac[1]), Number(frac[2])];
    if (m > 0) return { status: n >= m ? 'done' : n > 0 ? 'in_progress' : 'todo', word: frac[0] };
  }
  // Emoji-led cells (mixed colours read as partially done).
  const head = raw.slice(0, 12);
  const hasGreen = /✅|🟢|☑|✔|✓/u.test(head);
  const hasAmber = /🟡|🟠|⏳|🚧|🔄/u.test(head);
  const hasRed = /🔴|❌|⛔|🚫/u.test(head);
  if (hasGreen && !hasAmber && !hasRed) return { status: 'done', word: '✅' };
  if (hasAmber || (hasGreen && hasRed)) return { status: 'in_progress', word: '🟡 partial' };
  if (hasRed && !hasGreen) return { status: 'todo', word: '🔴' };

  const checks: [TaskStatus, RegExp][] = [
    ['in_progress', /\b(done bar \w+|partial(ly)?|in[ -]progress|wip|ongoing|started|underway|pilot|drafting|in review|almost)\b/i],
    ['blocked', /\b(blocked|waiting|on hold|stuck)\b/i],
    ['todo', /\b(todo|to do|pending|not started|not built|planned|open|missing|unstarted|queued|tbd|not yet)\b/i],
    ['done', /\b(done|complete[d]?|finished|shipped|delivered|merged|released|resolved|fixed|usable|verified|implemented|live|built|landed|passing|enabled|closed|strong)\b/i],
  ];
  let best: { status: TaskStatus; word: string; pos: number } | null = null;
  for (const [status, re] of checks) {
    const m = lead.match(re);
    if (m && m.index !== undefined && (!best || m.index < best.pos)) best = { status, word: m[0], pos: m.index };
  }
  return best ? { status: best.status, word: best.word } : null;
}

/** Explicit status markers written on a list item itself. */
export function statusFromItem(item: { text: string; fullText: string; struckMarker?: boolean; checkbox?: string | null }):
  | { status: TaskStatus | 'cancelled'; evidence: string }
  | null {
  const text = item.text;
  if (item.checkbox !== null && item.checkbox !== undefined) {
    switch (item.checkbox) {
      case 'x':
        return { status: 'done', evidence: 'Checked checkbox [x]' };
      case '~':
      case '/':
        return { status: 'in_progress', evidence: `Checkbox [${item.checkbox}] (in progress)` };
      case '!':
        return { status: 'blocked', evidence: 'Checkbox [!] (blocked)' };
      case '-':
        return { status: 'cancelled', evidence: 'Checkbox [-] (cancelled)' };
      default:
        break; // unchecked: other markers may still apply; default comes from the section
    }
  }
  if (item.struckMarker) return { status: 'done', evidence: 'Item struck through (~~…~~)' };
  const t = text.trim();
  if (/^~~[^~]{3,}~~/.test(t) || (t.startsWith('~~') && item.fullText.indexOf('~~', 2) > 0)) {
    return { status: 'done', evidence: 'Item struck through (~~…~~)' };
  }
  const head = item.fullText.slice(0, 220);
  if (/^(✅|☑|✔|✓)/u.test(t) || /^\*\*[^*]{0,80}✅/u.test(t)) return { status: 'done', evidence: '✅ marker on the item' };
  if (/^(⏳|🚧|🔄)/u.test(t)) return { status: 'in_progress', evidence: 'In-progress emoji marker' };
  if (/^(❌|⛔|🚫|🛑)/u.test(t)) return { status: 'blocked', evidence: 'Blocked emoji marker' };
  if (/^(⬜|☐)/u.test(t)) return { status: 'todo', evidence: 'Empty box marker' };
  if (/\*\*\s*(done|fixed|completed?|resolved|shipped)\b/i.test(head)) return { status: 'done', evidence: 'Bold "Done/Fixed" label on the item' };
  if (/\b(done|completed?|fixed|resolved)\s*\(?\s*20\d{2}-\d{2}-\d{2}/i.test(head)) return { status: 'done', evidence: '"Done/Fixed <date>" on the item' };
  if (/\*\*\s*(in progress|wip|partial)\b/i.test(head)) return { status: 'in_progress', evidence: 'Bold "In progress/partial" label' };
  if (/\*\*\s*blocked\b/i.test(head) || /\bblocked (by|on)\b/i.test(head.slice(0, 120))) return { status: 'blocked', evidence: '"Blocked" label on the item' };
  // "<noun phrase> complete" — but not an imperative "Complete the …" at the start.
  const plain = stripInline(text).slice(0, 80);
  if (/^\S+(\s+\S+){0,4}\s+(complete|completed|done|landed|shipped|finished)\b/i.test(plain) && !/^(complete|finish|ship)\b/i.test(plain)) {
    return { status: 'done', evidence: 'Item states it is complete' };
  }
  return null;
}

export function priorityFrom(text: string): Priority | undefined {
  const t = text;
  const p = t.match(/\bP([0-4])\b/);
  if (p) return (['critical', 'high', 'medium', 'low', 'low'] as Priority[])[Number(p[1])];
  const tier = t.match(/\btier\s*([1-4])\b/i);
  if (tier) return (['critical', 'high', 'medium', 'low'] as Priority[])[Number(tier[1]) - 1];
  const kw = t.match(/\bpriority\s*[:=-]?\s*\**\s*(critical|urgent|high|medium|normal|low)\b/i) ?? t.match(/\[(critical|urgent|high|medium|low)\]/i);
  if (kw) {
    const w = kw[1].toLowerCase();
    return w === 'urgent' ? 'critical' : w === 'normal' ? 'medium' : (w as Priority);
  }
  if (/\b(high|top) priority\b/i.test(t)) return 'high';
  if (/\blow priority\b/i.test(t)) return 'low';
  if (/^\s*🔴/u.test(t)) return 'critical';
  if (/^\s*🟠/u.test(t)) return 'high';
  return undefined;
}

function dueFrom(text: string): string | undefined {
  const m = text.match(/\b(due|deadline|due date|target date)\b[^0-9\n]{0,12}(20\d{2}-\d{2}-\d{2})/i);
  return m ? m[2] : undefined;
}

function depsFrom(text: string): string[] {
  const m = text.match(/\b(depends on|dependent on|blocked by|requires)\s+((?:[A-Z]{1,5}-?\d{1,4})(?:\s*(?:,|and|&|\/)\s*[A-Z]{1,5}-?\d{1,4})*)\b/);
  if (!m) return [];
  return m[2].split(/\s*(?:,|and|&|\/)\s*/).filter(Boolean);
}

// ---------------------------------------------------------------------------------------------
// Title / description shaping
// ---------------------------------------------------------------------------------------------

const LABEL_PREFIX = /^(\*\*)?\s*(done|open|todo|to do|next|blocked|in progress|wip|fixed|remaining|tooling|note|status)\s*:\s*(\*\*)?\s*/i;

function firstSentence(plain: string): { head: string; rest: string } {
  const cut = plain.search(/(?<=[a-z0-9)`'"])\.\s+(?=[A-Z])|\s+—\s+/);
  if (cut > 15 && cut < 160) return { head: plain.slice(0, cut), rest: plain.slice(cut).replace(/^[.\s—]+/, '') };
  return { head: plain, rest: '' };
}

export function shapeTitle(rawText: string): { title: string; description?: string } {
  let t = rawText.trim();
  t = t.replace(/^(✅|☑|✔|✓|⏳|🚧|🔄|❌|⛔|🚫|🛑|⬜|☐|▶)\s*/u, '');
  t = t.replace(LABEL_PREFIX, '');
  let title: string;
  let rest = '';
  // Bold lead: "**Title.** rest"
  const bold = t.match(/^~?~?\s*\*\*(.+?)\*\*\s*([:.—–-]?)\s*(.*)$/);
  if (bold && bold[1].length >= 3) {
    const lead = stripInline(bold[1]);
    const after = stripInline(bold[3]);
    // Only status/action labels give way to the text after them; a descriptive lead such as
    // "**Username form:** …" is itself the better title.
    const isLabel =
      (/:$/.test(lead) || bold[2] === ':') &&
      lead.split(/\s+/).length <= 5 &&
      after.length > 10 &&
      /\b(open|todo|to do|next|note|status|pending|blocked|remaining|follow|update|decision|action|gap)\b/i.test(lead);
    if (isLabel) {
      // "**Open with the business:** the auditor cannot …" → title from the text after the label.
      const s = firstSentence(after);
      title = s.head;
      rest = `${lead.replace(/:$/, '')}: ${s.rest}`.trim();
    } else {
      title = lead;
      rest = after;
    }
  } else {
    const s = firstSentence(stripInline(t));
    title = s.head;
    rest = s.rest;
  }
  title = title.replace(/[.:;,\s]+$/, '').replace(/^\d+[.)]\s+/, '');
  if (title.length > 160) {
    rest = title.slice(150) + (rest ? ' ' + rest : '');
    title = title.slice(0, 150).replace(/\s+\S*$/, '') + '…';
  }
  const description = rest.trim() ? rest.trim().slice(0, 900) : undefined;
  return { title: title || '(untitled)', description };
}

function hashId(...parts: string[]): string {
  return crypto.createHash('sha1').update(parts.join('\u0001')).digest('hex').slice(0, 14);
}

// ---------------------------------------------------------------------------------------------
// Main extraction
// ---------------------------------------------------------------------------------------------

interface ExtractOptions {
  projectId: string;
  file: string;
  role: DocRole;
}

const STATUS_HEADER = /\b(status|state|progress|done\??|stage)\b/i;
const GAP_HEADER = /\b(gap|remaining|next( step)?|to ?do|open|missing|follow[- ]?up|outstanding)\b/i;
const ID_HEADER = /^(id|#|ref|key|no\.?|nr)$/i;
const PRIORITY_HEADER = /^(priority|prio|severity|tier|p)$/i;
const DEPENDS_HEADER = /^(depends( on)?|dependencies|blocked by|requires|prereq(uisite)?s?)$/i;
const DUE_HEADER = /^(due|deadline|due date|target( date)?|eta)$/i;
const PLAN_HEADER = /^(effort|estimate|est\.?|owner|assignee|size|points|depends( on)?)$/i;
const MILESTONE_COL = /^(milestone|phase|sprint|release)$/i;
const TITLE_HEADER = /^(task|item|fix|work item|feature|title|area|deliverable|what|change|story|requirement|name|phase|milestone|.*deliverable)$/i;
const PLAN_ID = /^[A-Za-z]{1,5}-?\d{1,4}$/;

export function extractFromMarkdown(source: string, opts: ExtractOptions): ExtractResult {
  const doc = parseMarkdown(source);
  const res: ExtractResult = { title: doc.title, lineCount: doc.lines.length, tasks: [], milestones: [], issues: [] };
  const { file, projectId, role } = opts;
  const seen = new Map<string, number>();
  let rank = 0;
  const wholeDocIsPlan = role === 'todo' || role === 'roadmap';

  const makeId = (kind: string, title: string) => {
    const key = `${kind}|${title.toLowerCase().replace(/\s+/g, ' ')}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return hashId(projectId, file, key, String(n));
  };

  const stack: HeadingInfo[] = [];

  /**
   * The effective context of the current position. A heading's own kind wins; an unclassified
   * heading inherits its parent's kind only when it is a grouping label (pseudo heading,
   * "P0", "Phase 2", "v1.1", ≤3 words) or the whole document is a plan (TODO/ROADMAP files).
   */
  const effective = () => {
    let kind: SectionKind = 'neutral';
    let priority: Priority | undefined;
    let date: string | undefined;
    let milestoneName: string | undefined;
    let skip = false;
    let chainOpen = true;
    for (let i = stack.length - 1; i >= 0; i--) {
      const h = stack[i];
      if (h.kind === 'skip') skip = true;
      if (chainOpen && kind === 'neutral') {
        if (h.kind !== 'neutral' && h.kind !== 'skip' && (h.level > 1 || wholeDocIsPlan)) kind = h.kind;
        else if (h.kind === 'neutral' && !(h.inherits || wholeDocIsPlan)) chainOpen = false;
      }
      if (!priority && h.priority) priority = h.priority;
      if (!date && h.date) date = h.date;
      if (!milestoneName && h.milestoneName) milestoneName = h.milestoneName;
    }
    const top = stack[stack.length - 1];
    const selfTask = top?.selfTask;
    const category = stack
      .filter((h) => h.level > 1 && !h.selfTask)
      .map((h) => stripInline(h.text))
      .slice(-2)
      .join(' › ');
    return {
      kind: skip ? ('skip' as SectionKind) : kind,
      immediateKind: top?.kind ?? 'neutral',
      priority,
      date,
      milestoneName,
      selfTask,
      category: category || undefined,
      top,
    };
  };

  const pushTask = (t: Omit<RawTask, 'id' | 'rank'> & { idKind: string }) => {
    if (res.tasks.length >= 800) return;
    const { idKind, ...rest } = t;
    res.tasks.push({ ...rest, id: makeId(idKind, rest.title), rank: rank++ });
  };

  // Status / date hints near the top of the document.
  const head = doc.lines.slice(0, 60).join('\n');
  const asOf = head.match(/\b(?:status\s+)?as of\s*\**\s*(20\d{2}-\d{2}-\d{2})/i) ?? head.match(/^\s*\**date:?\**\s*:?\s*\**(20\d{2}-\d{2}-\d{2})/im);
  if (asOf) res.asOf = asOf[1];
  for (let i = 0; i < Math.min(doc.lines.length, 80); i++) {
    const l = doc.lines[i];
    const m = l.match(/^\s*\**status\**\s*[:：]\s*\**\s*(.{3,90}?)\**\s*$/i) ?? l.match(/\bcurrent phase is \*\*(.{3,60}?)\*\*/i);
    if (m) {
      res.documentedStatus = { text: stripInline(m[1]), source: { file, line: i + 1, kind: 'paragraph' } };
      break;
    }
  }

  for (const b of doc.blocks) {
    if (b.type === 'heading') {
      handleHeading(b as HeadingBlock);
      continue;
    }

    // A pseudo heading ("**What is left:**") governs the list or table right after it; prose
    // following that list ends its scope.
    const topNow = stack[stack.length - 1];
    if (topNow?.pseudo) {
      if (b.type === 'paragraph' && topNow.consumed) stack.pop();
      else if (b.type === 'list_item' || b.type === 'table') topNow.consumed = true;
    }

    const ctx = effective();

    if (b.type === 'list_item') handleListItem(b as ListItemBlock, ctx);
    else if (b.type === 'paragraph') handleParagraph(b as ParagraphBlock, ctx);
    else if (b.type === 'table') handleTable(b as TableBlock, ctx);
  }

  // ---- Milestones: link tasks that name a milestone.
  for (const m of res.milestones) {
    const key = (m.name.match(MILESTONE_NAME)?.[0] ?? m.name).toLowerCase();
    for (const t of res.tasks) {
      if (t.milestone && t.milestone.toLowerCase().startsWith(key)) m.taskIds.push(t.id);
    }
  }
  // Milestone-named headings with tasks underneath become milestones too.
  const byMilestone = new Map<string, RawTask[]>();
  for (const t of res.tasks) {
    if (!t.milestone) continue;
    const list = byMilestone.get(t.milestone) ?? [];
    list.push(t);
    byMilestone.set(t.milestone, list);
  }
  for (const [name, ts] of byMilestone) {
    const key = (name.match(MILESTONE_NAME)?.[0] ?? name).toLowerCase();
    if (res.milestones.some((m) => m.name.toLowerCase().startsWith(key))) continue;
    const done = ts.filter((t) => t.status === 'done').length;
    res.milestones.push({
      id: makeId('milestone', name),
      name,
      status: done === ts.length ? 'done' : done > 0 || ts.some((t) => t.status === 'in_progress') ? 'in_progress' : 'todo',
      progress: Math.round((done / ts.length) * 100),
      progressBasis: `${done} of ${ts.length} tasks under this heading are done`,
      source: ts[0].source,
      taskIds: ts.map((t) => t.id),
      date: ts.find((t) => t.date)?.date,
    });
  }

  return res;

  // ------------------------------------------------------------------------------------------

  function handleHeading(h: HeadingBlock) {
    if (h.pseudo) {
      while (stack.length && stack[stack.length - 1].pseudo) stack.pop();
    } else {
      while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
    }
    const text = stripInline(h.text);
    const kind = classifyHeading(text);
    const words = text.split(/\s+/).filter(Boolean).length;
    const info: HeadingInfo = {
      level: h.level,
      text: h.text,
      line: h.line,
      kind,
      pseudo: h.pseudo,
      priority: priorityFrom(text),
      date: findAnyDate(text),
      inherits: h.pseudo || words <= 3 || GROUPING_HEAD.test(text),
      sawProse: false,
      consumed: false,
    };
    if (MILESTONE_NAME.test(text)) info.milestoneName = text.replace(/\s*\(.*\)\s*$/, '');

    if (h.level > 1 && !h.pseudo) {
      const self = text.match(SELF_TASK);
      const paren = self ? null : text.match(SELF_TASK_PAREN);
      if (self || paren) {
        const status: TaskStatus = self ? 'done' : /blocked|on hold/i.test(paren![2]) ? 'blocked' : 'in_progress';
        const titleText = self ? self[3] : paren![1];
        const shaped = shapeTitle(titleText.replace(/\s*\((20\d{2}-\d{2}-\d{2}[^)]*)\)/, ''));
        const parent = effective();
        pushTask({
          idKind: 'heading',
          title: shaped.title,
          status,
          priority: info.priority ?? parent.priority ?? 'none',
          category: parent.category,
          milestone: parent.milestoneName,
          source: { file, line: h.line, kind: 'heading' },
          evidence: self ? `Heading starts with "${self[2]}"` : `Heading marked "(${paren![2]})"`,
          dependencies: [],
          date: info.date ?? parent.date,
          writeback: false,
        });
        info.selfTask = { title: shaped.title, status, index: res.tasks.length - 1 };
        info.kind = status === 'done' ? 'done' : status === 'blocked' ? 'blocked' : 'in_progress';
      }
    }
    stack.push(info);
  }

  function handleListItem(item: ListItemBlock, ctx: ReturnType<typeof effective>) {
    const explicit = statusFromItem(item);
    const isCheckbox = item.checkbox !== null;

    // Self-task headings own their bullets as description, except labelled sub-items.
    if (ctx.selfTask && !isCheckbox) {
      const label =
        item.text.match(/^\*\*\s*(open|todo|to do|next|blocked|remaining|done)\s*:\s*\*\*\s*(.*)$/i) ??
        item.text.match(/^(open|todo|next|blocked|remaining)\s*:\s*(.*)$/i);
      if (label && item.indent < 2) {
        const lw = label[1].toLowerCase();
        const status: TaskStatus = lw === 'done' ? 'done' : lw === 'blocked' ? 'blocked' : 'todo';
        const shaped = shapeTitle(label[2] || item.fullText);
        pushTask({
          idKind: 'sublabel',
          title: shaped.title,
          description: shaped.description,
          status,
          priority: ctx.priority ?? 'none',
          category: ctx.selfTask.title,
          milestone: ctx.milestoneName,
          source: { file, line: item.line, kind: 'list' },
          evidence: `Labelled "${label[1]}:" under heading "${ctx.selfTask.title}"`,
          dependencies: depsFrom(item.fullText),
          date: findAnyDate(item.fullText) ?? ctx.date,
          writeback: false,
        });
      } else if (item.indent < 2) {
        const parent = res.tasks[ctx.selfTask.index];
        if (parent) {
          const cur = parent.description ?? '';
          if (cur.length < 700) parent.description = (cur ? cur + '\n• ' : '• ') + stripInline(item.fullText).slice(0, 400);
        }
      }
      return;
    }

    if (ctx.kind === 'skip') return;

    if (ctx.kind === 'issues' && !isCheckbox) {
      if (item.indent >= 2) return;
      if (explicit?.status === 'done') return; // a struck-through / "Fixed <date>" gap is resolved
      const shaped = shapeTitle(item.fullText);
      res.issues.push({ id: makeId('issue', shaped.title), title: shaped.title, detail: shaped.description, category: ctx.category, source: { file, line: item.line, kind: 'list' } });
      return;
    }

    const sectionStatus = KIND_TO_STATUS[ctx.kind];
    if (!isCheckbox && sectionStatus === undefined) return;
    // Nested plain bullets are detail of their parent, not separate tasks.
    if (!isCheckbox && item.indent >= 2) {
      const parent = res.tasks[res.tasks.length - 1];
      if (parent && parent.source.line < item.line) {
        const cur = parent.description ?? '';
        if (cur.length < 700) parent.description = (cur ? cur + '\n• ' : '• ') + stripInline(item.fullText).slice(0, 300);
      }
      return;
    }
    if (explicit?.status === 'cancelled') return;
    if (role === 'changelog' && !isCheckbox) return; // changelog bullets are history, not tasks

    let status: TaskStatus;
    let evidence: string;
    if (explicit) {
      status = explicit.status as TaskStatus;
      evidence = explicit.evidence;
    } else if (isCheckbox) {
      status = sectionStatus === 'backlog' || sectionStatus === 'blocked' ? sectionStatus : 'todo';
      evidence = 'Unchecked checkbox [ ]' + (sectionStatus && sectionStatus !== 'todo' ? ` in a "${sectionLabel(ctx.kind)}" section` : '');
    } else {
      status = sectionStatus!;
      evidence = `Listed under a "${sectionLabel(ctx.kind)}" heading`;
    }
    const shaped = shapeTitle(item.fullText);
    pushTask({
      idKind: isCheckbox ? 'checkbox' : 'list',
      title: shaped.title,
      description: shaped.description,
      status,
      priority: priorityFrom(item.fullText) ?? ctx.priority ?? 'none',
      category: ctx.category,
      milestone: ctx.milestoneName,
      source: { file, line: item.line, kind: isCheckbox ? 'checkbox' : 'list' },
      evidence,
      dependencies: depsFrom(item.fullText),
      date: findAnyDate(item.fullText) ?? ctx.date,
      dueDate: dueFrom(item.fullText),
      writeback: isCheckbox && (item.checkbox === ' ' || item.checkbox === 'x'),
    });
  }

  function handleParagraph(p: ParagraphBlock, ctx: ReturnType<typeof effective>) {
    if (!res.firstParagraph && stack.filter((h) => !h.pseudo).length <= 2 && p.text.length > 40 && !/^[>|!<[]/.test(p.text) && !/^\*\*?(status|date|canonical|plan)\b/i.test(p.text)) {
      res.firstParagraph = stripInline(p.text).slice(0, 600);
    }
    if (/(nothing is uncommitted|nothing uncommitted|working tree (is )?clean|no uncommitted changes)/i.test(p.text)) {
      res.claimsClean = { file, line: p.line, kind: 'paragraph' };
    }
    const lead = p.text.match(/^\*\*([^*]{3,80})\*\*/);
    const top = ctx.top;
    if (!lead) {
      if (top) top.sawProse = true;
      return;
    }
    if (ctx.selfTask || ctx.kind === 'skip' || ctx.kind === 'neutral' || ctx.kind === 'milestones' || ctx.kind === 'done') return;
    // Bold-led paragraphs are items only while a section is a run of such items
    // ("**Phase 3** — …"); after ordinary prose they are emphasis, not a list.
    if (top?.sawProse) return;
    if (/^(note|why|how|tip|warning|important|example)\b/i.test(lead[1])) return;
    const explicit = statusFromItem({ text: p.text, fullText: p.text });
    if (ctx.kind === 'issues') {
      if (explicit?.status === 'done') return;
      const shaped = shapeTitle(p.text);
      res.issues.push({ id: makeId('issue', shaped.title), title: shaped.title, detail: shaped.description, category: ctx.category, source: { file, line: p.line, kind: 'paragraph' } });
      return;
    }
    const sectionStatus = KIND_TO_STATUS[ctx.kind];
    if (!sectionStatus || explicit?.status === 'cancelled') return;
    const shaped = shapeTitle(p.text);
    pushTask({
      idKind: 'para',
      title: shaped.title,
      description: shaped.description,
      status: (explicit?.status as TaskStatus) ?? sectionStatus,
      priority: priorityFrom(p.text) ?? ctx.priority ?? 'none',
      category: ctx.category,
      milestone: ctx.milestoneName,
      source: { file, line: p.line, kind: 'paragraph' },
      evidence: explicit?.evidence ?? `Bold-led item under a "${sectionLabel(ctx.kind)}" heading`,
      dependencies: depsFrom(p.text),
      date: findAnyDate(p.text) ?? ctx.date,
      dueDate: dueFrom(p.text),
      writeback: false,
    });
  }

  function handleTable(t: TableBlock, ctx: ReturnType<typeof effective>) {
    if (ctx.kind === 'skip' || ctx.selfTask || t.rows.length === 0) return;
    const hdr = t.header.map((h) => stripInline(h));
    const find = (re: RegExp) => hdr.findIndex((h) => re.test(h));
    const statusCol = find(STATUS_HEADER);
    const idCol = find(ID_HEADER);
    const prioCol = find(PRIORITY_HEADER);
    const depCol = find(DEPENDS_HEADER);
    const dueCol = find(DUE_HEADER);
    const msCol = find(MILESTONE_COL);
    const planLike = hdr.some((h) => PLAN_HEADER.test(h));
    let gapCol = hdr.findIndex((h, i) => i !== statusCol && GAP_HEADER.test(h));
    let titleCol = hdr.findIndex((h, i) => i !== statusCol && i !== idCol && TITLE_HEADER.test(h));
    if (titleCol < 0) titleCol = hdr.findIndex((_h, i) => i !== statusCol && i !== idCol && i !== gapCol);
    if (titleCol < 0) return;
    if (gapCol === titleCol) gapCol = -1;

    const cell = (r: { cells: string[] }, i: number) => (i >= 0 && i < r.cells.length ? r.cells[i] : '');
    const firstCells = t.rows.map((r) => stripInline(cell(r, idCol >= 0 ? idCol : titleCol)));
    const milestoneRows = firstCells.filter((c) => MILESTONE_NAME.test(c)).length;
    const hdrMilestone = hdr[titleCol]?.match(/^(m\d+|phase\s*\d+)\s+deliverables?/i)?.[1];
    const recognised = statusCol >= 0 ? t.rows.filter((r) => statusFromCell(cell(r, statusCol))).length : 0;
    const isMilestoneTable =
      statusCol >= 0 && !hdrMilestone && (milestoneRows >= Math.max(2, Math.ceil(t.rows.length / 2)) || (ctx.immediateKind === 'milestones' && recognised > 0));

    if (ctx.kind === 'issues') {
      for (const r of t.rows) {
        const raw = cell(r, titleCol);
        if (/^~~/.test(raw.trim())) continue;
        const shaped = shapeTitle(raw);
        if (shaped.title === '(untitled)') continue;
        const detail = r.cells.filter((_c, i) => i !== titleCol).map(stripInline).filter(Boolean).join(' — ');
        res.issues.push({ id: makeId('issue', shaped.title), title: shaped.title, detail: detail || shaped.description, category: ctx.category, source: { file, line: r.line, kind: 'table' } });
      }
      return;
    }

    if (isMilestoneTable) {
      for (const r of t.rows) {
        const fullName = stripInline([idCol >= 0 && idCol !== titleCol ? cell(r, idCol) : '', cell(r, titleCol)].filter(Boolean).join(' '));
        if (!fullName) continue;
        const c = cell(r, statusCol);
        const st = statusFromCell(c);
        const frac = stripInline(c).match(/\b(\d+)\s+of\s+(\d+)\b/);
        let progress: number | null = null;
        let basis = 'No percentage documented';
        if (frac && Number(frac[2]) > 0) {
          progress = Math.round((Number(frac[1]) / Number(frac[2])) * 100);
          basis = `"${frac[0]}" in the status column`;
        } else if (st?.status === 'done') {
          progress = 100;
          basis = `Status reads "${st.word}"`;
        }
        res.milestones.push({
          id: makeId('milestone', fullName),
          name: fullName.slice(0, 120),
          status: st?.status ?? 'todo',
          progress,
          progressBasis: basis,
          detail: stripInline(c).slice(0, 500) || undefined,
          date: findAnyDate(c),
          source: { file, line: r.line, kind: 'table' },
          taskIds: [],
        });
        if (gapCol >= 0) pushGap(r, fullName);
      }
      return;
    }

    const sectionStatus = KIND_TO_STATUS[ctx.kind];
    const crossRefOk = idCol >= 0 && statusCol < 0 && planLike;
    // A status column outside a task section must look like a real status column: at least two
    // rows and half of them carrying a recognisable status word.
    const statusTableOk = statusCol >= 0 && (sectionStatus !== undefined || (t.rows.length >= 2 && recognised >= Math.ceil(t.rows.length / 2)));
    if (!statusTableOk && gapCol < 0 && !crossRefOk) return;
    if (gapCol >= 0 && statusCol < 0 && sectionStatus === undefined && !planLike) return;

    for (const r of t.rows) {
      const titleCell = cell(r, titleCol);
      const idCell = idCol >= 0 ? stripInline(cell(r, idCol)) : '';
      const rowTitle = stripInline(titleCell);
      if (!rowTitle && !idCell) continue;
      let status: TaskStatus | undefined;
      let evidence = '';
      if (statusTableOk) {
        const st = statusFromCell(cell(r, statusCol));
        if (st) {
          status = st.status;
          evidence = `Status column "${hdr[statusCol] || 'status'}" reads "${st.word}"`;
        } else if (sectionStatus) {
          status = sectionStatus;
          evidence = `Row under a "${sectionLabel(ctx.kind)}" heading (status cell not recognised)`;
        }
      } else if (crossRefOk && PLAN_ID.test(idCell)) {
        const xr = crossRef(idCell, doc.lines);
        status = xr?.status ?? 'todo';
        evidence = xr ? xr.evidence : `Plan item ${idCell} — no completion marker next to "${idCell}" anywhere in this document`;
      }

      if (status) {
        const shaped = shapeTitle(titleCell || idCell);
        const title = idCell && idCol !== titleCol ? `${idCell} · ${shaped.title}` : shaped.title;
        const extra = r.cells
          .map((c, i) => (i === titleCol || i === idCol || i === statusCol || i === gapCol ? '' : stripInline(c) ? `${hdr[i] || 'Note'}: ${stripInline(c)}` : ''))
          .filter(Boolean)
          .join(' · ');
        const statusText = statusCol >= 0 ? stripInline(cell(r, statusCol)) : '';
        const desc = [shaped.description, statusText.length > 30 ? statusText : '', extra].filter(Boolean).join('\n');
        const prioCell = prioCol >= 0 ? cell(r, prioCol) : '';
        pushTask({
          idKind: 'table',
          title,
          description: desc ? desc.slice(0, 900) : undefined,
          status,
          priority: priorityFrom(prioCell) ?? priorityWord(prioCell) ?? priorityFrom(titleCell) ?? ctx.priority ?? 'none',
          category: ctx.category,
          milestone: (msCol >= 0 ? stripInline(cell(r, msCol)) : undefined) || hdrMilestone || ctx.milestoneName,
          source: { file, line: r.line, kind: 'table' },
          evidence,
          dependencies: depCol >= 0 ? splitDeps(cell(r, depCol)) : depsFrom(r.cells.join(' ')),
          date: findAnyDate(r.cells.join(' ')) ?? ctx.date,
          dueDate: dueCol >= 0 ? findDate(cell(r, dueCol)) : undefined,
          writeback: false,
        });
      }
      if (gapCol >= 0) pushGap(r, rowTitle || idCell);
    }

    function pushGap(r: { line: number; cells: string[] }, area: string) {
      let gapRaw = cell(r, gapCol);
      const gap = stripInline(gapRaw);
      if (!gap || /^(—|-|–|none|n\/a|nothing|no gap)\.?$/i.test(gap)) return;
      if (/^~~/.test(gapRaw.trim()) && gapRaw.trim().endsWith('~~')) return; // struck: resolved
      // "a ✅; b; c ✅" — parts already marked resolved are dropped; if nothing is left, so is the gap.
      const open = gapRaw.split(/\s*;\s*/).filter((s) => !/✅|~~.+~~|\b(built|done|fixed|resolved)\s*\.?\s*$/iu.test(s));
      if (!open.length) return;
      gapRaw = open.join('; ');
      const shaped = shapeTitle(gapRaw);
      pushTask({
        idKind: 'gap',
        title: shaped.title,
        description: shaped.description,
        status: 'todo',
        priority: ctx.priority ?? 'none',
        category: area ? stripInline(area).slice(0, 120) : ctx.category,
        milestone: ctx.milestoneName,
        source: { file, line: r.line, kind: 'table' },
        evidence: `"${hdr[gapCol]}" column of a status table`,
        dependencies: [],
        date: findAnyDate(gapRaw) ?? ctx.date,
        writeback: false,
      });
    }
  }
}

function sectionLabel(kind: SectionKind): string {
  switch (kind) {
    case 'done':
      return 'Done';
    case 'in_progress':
      return 'In progress';
    case 'blocked':
      return 'Blocked';
    case 'todo':
      return 'To do / next';
    case 'backlog':
      return 'Backlog / open';
    case 'milestones':
      return 'Milestones';
    default:
      return kind;
  }
}

function priorityWord(cell: string): Priority | undefined {
  const w = stripInline(cell).toLowerCase();
  if (!w) return undefined;
  if (/^(critical|urgent|blocker)/.test(w)) return 'critical';
  if (/^high/.test(w)) return 'high';
  if (/^(medium|normal|mid)/.test(w)) return 'medium';
  if (/^low/.test(w)) return 'low';
  return undefined;
}

function splitDeps(cell: string): string[] {
  const c = stripInline(cell);
  if (!c || /^(—|-|–|none|n\/a)$/i.test(c)) return [];
  return c
    .split(/\s*[,;+&]\s*|\s+and\s+/)
    .map((s) => s.trim())
    .filter((s) => s && s.length <= 40);
}

/**
 * For plan tables keyed by short IDs (R1, T-12 …) that have no status column, look for a
 * completion marker written next to the same ID elsewhere in the document — e.g. "R1 ✅" or
 * "R3 done ✅". Table rows are ignored so the plan table cannot vouch for itself.
 */
export function crossRef(id: string, lines: string[]): { status: TaskStatus; evidence: string } | null {
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![\\w-])${esc}(?![\\w-])[^\\n|]{0,28}?(✅|\\bdone\\b|\\bcompleted?\\b|\\bpartial\\b|\\bin progress\\b|\\bblocked\\b)`, 'iu');
  let partial: { line: number; word: string } | null = null;
  let blocked: { line: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith('|')) continue;
    const m = lines[i].match(re);
    if (!m) continue;
    const w = m[1].toLowerCase();
    if (w === '✅' || w === 'done' || w.startsWith('complete')) {
      return { status: 'done', evidence: `"${id} … ${m[1]}" written on line ${i + 1}` };
    }
    if ((w === 'partial' || w === 'in progress') && !partial) partial = { line: i + 1, word: m[1] };
    if (w === 'blocked' && !blocked) blocked = { line: i + 1 };
  }
  if (partial) return { status: 'in_progress', evidence: `"${id} … ${partial.word}" written on line ${partial.line}` };
  if (blocked) return { status: 'blocked', evidence: `"${id} … blocked" written on line ${blocked.line}` };
  return null;
}
