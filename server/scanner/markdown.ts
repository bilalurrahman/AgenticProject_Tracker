// A small line-oriented Markdown reader. It is deliberately not a full CommonMark parser: the
// scanner needs line numbers for every item (so the UI can point at the source) and a handful of
// block types, and it must treat documentation as untrusted text — nothing here evaluates,
// renders or executes anything.

export interface HeadingBlock {
  type: 'heading';
  line: number;
  level: number;
  text: string;
  /** True for a standalone bold line acting as a sub-heading, e.g. "**What is left:**". */
  pseudo: boolean;
}

export interface ListItemBlock {
  type: 'list_item';
  line: number;
  endLine: number;
  indent: number;
  ordered: boolean;
  /** Raw checkbox mark: ' ', 'x', '~', '/', '!', '-' — or null for a plain bullet. */
  checkbox: string | null;
  /** First line of the item text (marker removed). */
  text: string;
  /** Item text including continuation lines. */
  fullText: string;
  /** The whole item was wrapped in ~~strikethrough~~ including its marker (e.g. "~~1. foo~~"). */
  struckMarker: boolean;
}

export interface TableBlock {
  type: 'table';
  line: number;
  header: string[];
  rows: { line: number; cells: string[] }[];
}

export interface ParagraphBlock {
  type: 'paragraph';
  line: number;
  text: string;
}

export type Block = HeadingBlock | ListItemBlock | TableBlock | ParagraphBlock;

export interface ParsedDoc {
  blocks: Block[];
  lines: string[];
  title?: string;
}

const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_RE = /^(\s*)([-*+]|\d{1,3}[.)])\s+(?:\[([ xX~/!-])\]\s+)?(.*)$/;
const STRUCK_LIST_RE = /^(\s*)~~\s*([-*+]|\d{1,3}[.)])\s+(.*)$/;
const FENCE_RE = /^\s*(```|~~~)/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const PSEUDO_HEADING_RE = /^\*\*([^*]{2,120}?)\*\*:?\s*$|^\*\*([^*]{2,120}?):\*\*\s*$/;

/** Split a Markdown table row into trimmed cells, honouring escaped pipes and code spans. */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '`') inCode = !inCode;
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

export function parseMarkdown(source: string): ParsedDoc {
  const text = source.replace(/^﻿/, '');
  const lines = text.split(/\r?\n/);
  const blocks: Block[] = [];
  let inFence = false;
  let fenceToken = '';
  let inHtmlComment = false;
  let title: string | undefined;
  let currentList: ListItemBlock | null = null;
  let para: ParagraphBlock | null = null;

  const closeList = () => {
    currentList = null;
  };
  const closePara = () => {
    para = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;

    // Fenced code: skip entirely — commands or snippets in docs are never interpreted.
    const fence = raw.match(FENCE_RE);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceToken = fence[1];
      } else if (raw.trim().startsWith(fenceToken)) {
        inFence = false;
      }
      closeList();
      closePara();
      continue;
    }
    if (inFence) continue;

    // HTML comments.
    if (inHtmlComment) {
      if (raw.includes('-->')) inHtmlComment = false;
      continue;
    }
    if (raw.trim().startsWith('<!--')) {
      if (!raw.includes('-->')) inHtmlComment = true;
      continue;
    }

    if (raw.trim() === '') {
      closePara();
      // A blank line does not necessarily end a list (loose lists), but continuation must be
      // indented; handled below.
      continue;
    }

    const h = raw.match(HEADING_RE);
    if (h) {
      closeList();
      closePara();
      const htext = h[2].trim();
      blocks.push({ type: 'heading', line: lineNo, level: h[1].length, text: htext, pseudo: false });
      if (!title && h[1].length === 1) title = htext;
      continue;
    }

    // Tables: a row of pipes followed by a separator row.
    if (raw.trim().startsWith('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      closeList();
      closePara();
      const header = splitRow(raw);
      const table: TableBlock = { type: 'table', line: lineNo, header, rows: [] };
      i += 1; // skip separator
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
        i += 1;
        table.rows.push({ line: i + 1, cells: splitRow(lines[i]) });
      }
      blocks.push(table);
      continue;
    }

    const struck = raw.match(STRUCK_LIST_RE);
    const li = struck ? null : raw.match(LIST_RE);
    if (li || struck) {
      closePara();
      const indent = (li ? li[1] : struck![1]).replace(/\t/g, '    ').length;
      const marker = li ? li[2] : struck![2];
      const body = li ? li[4] : struck![3];
      const item: ListItemBlock = {
        type: 'list_item',
        line: lineNo,
        endLine: lineNo,
        indent,
        ordered: /\d/.test(marker),
        checkbox: li && li[3] !== undefined ? li[3].toLowerCase() : null,
        text: body.trim(),
        fullText: body.trim(),
        struckMarker: !!struck,
      };
      blocks.push(item);
      currentList = item;
      continue;
    }

    // Continuation of a list item: indented text following an item.
    const lead = raw.match(/^(\s*)/)![1].replace(/\t/g, '    ').length;
    const openList = currentList as ListItemBlock | null;
    if (openList && lead > openList.indent && lead >= 2) {
      openList.fullText += ' ' + raw.trim();
      openList.endLine = lineNo;
      continue;
    }
    // Lazy continuation (no blank line, not indented) directly after an item line.
    if (openList && openList.endLine === lineNo - 1 && !raw.trim().startsWith('|')) {
      openList.fullText += ' ' + raw.trim();
      openList.endLine = lineNo;
      continue;
    }
    closeList();

    const trimmed = raw.trim();
    const pseudo = trimmed.match(PSEUDO_HEADING_RE);
    if (pseudo && !para) {
      blocks.push({ type: 'heading', line: lineNo, level: 7, text: (pseudo[1] ?? pseudo[2]).trim(), pseudo: true });
      continue;
    }

    const openPara = para as ParagraphBlock | null;
    if (openPara) {
      openPara.text += ' ' + trimmed;
    } else {
      const p: ParagraphBlock = { type: 'paragraph', line: lineNo, text: trimmed };
      blocks.push(p);
      para = p;
    }
  }

  return { blocks, lines, title };
}

/** Remove Markdown decoration, leaving readable plain text. Never produces HTML. */
export function stripInline(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b ?? a)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]{1,200}>/g, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1$2')
    .replace(/~~/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** First ISO date (yyyy-mm-dd) in a string. */
export function findDate(s: string): string | undefined {
  const m = s.match(/\b(20\d{2}|19\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  return m ? m[0] : undefined;
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06', july: '07',
  august: '08', september: '09', october: '10', november: '11', december: '12',
};

/** ISO date, or a long-form date such as "9 November 2026". */
export function findAnyDate(s: string): string | undefined {
  const iso = findDate(s);
  if (iso) return iso;
  const m = s.match(/\b([0-3]?\d)\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b/i);
  if (m) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
  return undefined;
}
