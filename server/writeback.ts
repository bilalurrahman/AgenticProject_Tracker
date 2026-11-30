// Optional, explicit write-back of a task status to its Markdown source.
//
// Safety model:
//  * Only checkbox items ("- [ ] …" / "- [x] …") are supported: flipping the mark is the only
//    edit that cannot change the meaning of surrounding prose.
//  * A preview is always produced first; applying requires the SHA-256 of the file as it was
//    previewed, so a file edited in the meantime is never overwritten.
//  * The target must resolve inside the configured root, be a Markdown file and be UTF-8.
//  * The original file is copied to data/backups/ before it is replaced.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Project, Task, WritebackPreview } from '../shared/types.ts';
import { getSettings } from './config.ts';
import { DATA_DIR } from './paths.ts';
import { assertMarkdown, resolveInsideRoot } from './safety.ts';
import { shapeTitle } from './scanner/extract.ts';

const CHECKBOX_LINE = /^(\s*(?:[-*+]|\d{1,3}[.)])\s+)\[([ xX])\](\s.*)$/;

export class WritebackError extends Error {
  status = 409;
}

interface Located {
  abs: string;
  bytes: Buffer;
  text: string;
  eol: string;
  bom: boolean;
  lines: string[];
  index: number;
}

function locate(project: Project, task: Task): Located {
  if (task.origin !== 'doc' || !task.source || task.source.kind !== 'checkbox' || !task.writeback) {
    throw new WritebackError('Only Markdown checkbox items can be written back. This change stays in the dashboard.');
  }
  const settings = getSettings();
  const abs = resolveInsideRoot(settings.rootDir, `${project.relPath}/${task.source.file}`);
  assertMarkdown(abs);
  const bytes = fs.readFileSync(abs);
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    throw new WritebackError('The file is UTF-16 encoded; write-back only edits UTF-8 files.');
  }
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const text = bytes.toString('utf8').replace(/^﻿/, '');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  // The scanner titles an item from its full text, continuation lines included.
  const itemText = (i: number, first: string) => {
    let s = first;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (!l.trim() || /^\s*([-*+]|\d{1,3}[.)])\s/.test(l) || /^\s*(#|\||```|~~~)/.test(l)) break;
      s += ' ' + l.trim();
    }
    return s;
  };
  const matches = (i: number) => {
    const m = lines[i]?.match(CHECKBOX_LINE);
    if (!m) return false;
    if (shapeTitle(itemText(i, m[3].trim())).title === task.title) return true;
    // Loose lists can continue past a blank line; fall back to a long shared prefix.
    const head = shapeTitle(m[3].trim()).title.replace(/…$/, '');
    return head.length >= 24 && task.title.startsWith(head);
  };
  let index = task.source.line - 1;
  if (!matches(index)) {
    // The file may have shifted since the scan; look nearby for the same item.
    index = -1;
    for (let d = 1; d <= 40 && index < 0; d++) {
      if (matches(task.source.line - 1 - d)) index = task.source.line - 1 - d;
      else if (matches(task.source.line - 1 + d)) index = task.source.line - 1 + d;
    }
    if (index < 0) throw new WritebackError('The checkbox could not be found in the file any more. Refresh and try again.');
  }
  return { abs, bytes, text, eol, bom, lines, index };
}

export function previewWriteback(project: Project, task: Task): WritebackPreview {
  let loc: Located;
  try {
    loc = locate(project, task);
  } catch (e) {
    return {
      taskId: task.id,
      file: task.source?.file ?? '',
      line: task.source?.line ?? 0,
      before: '',
      after: '',
      fileHash: '',
      supported: false,
      reason: (e as Error).message,
    };
  }
  const before = loc.lines[loc.index];
  const m = before.match(CHECKBOX_LINE)!;
  const mark = task.status === 'done' ? 'x' : ' ';
  const after = `${m[1]}[${mark}]${m[3]}`;
  const reason =
    before === after
      ? 'The document already says this. Nothing to write.'
      : task.status !== 'done' && task.status !== 'todo'
        ? `Markdown checkboxes record only done / not done, so "${task.status.replace('_', ' ')}" is written as an unchecked box.`
        : undefined;
  return {
    taskId: task.id,
    file: task.source!.file,
    line: loc.index + 1,
    before,
    after,
    fileHash: crypto.createHash('sha256').update(loc.bytes).digest('hex'),
    supported: before !== after,
    reason,
  };
}

export function applyWriteback(project: Project, task: Task, expectedHash: string): { file: string; line: number; backup: string } {
  const loc = locate(project, task);
  const hash = crypto.createHash('sha256').update(loc.bytes).digest('hex');
  if (hash !== expectedHash) throw new WritebackError('The file changed after the preview. Preview again before writing.');
  const preview = previewWriteback(project, task);
  if (!preview.supported) throw new WritebackError(preview.reason ?? 'Nothing to write.');
  loc.lines[loc.index] = preview.after;
  const out = (loc.bom ? '﻿' : '') + loc.lines.join(loc.eol);

  const backupDir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(backupDir, `${stamp}__${project.id}__${task.source!.file.replace(/[\\/]/g, '__')}`);
  fs.writeFileSync(backup, loc.bytes);

  const tmp = `${loc.abs}.tracker-${process.pid}.tmp`;
  fs.writeFileSync(tmp, out, 'utf8');
  fs.renameSync(tmp, loc.abs);
  return { file: task.source!.file, line: loc.index + 1, backup };
}
