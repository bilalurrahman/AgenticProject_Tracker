import fs from 'node:fs';
import path from 'node:path';

export interface WalkOptions {
  maxDepth: number;
  excludeDirs: Set<string>;
  maxEntries?: number;
  /** Return false to skip descending into a directory. */
  enterDir?: (abs: string, name: string, depth: number) => boolean;
}

export interface WalkEntry {
  abs: string;
  rel: string;
  name: string;
  depth: number;
  isDir: boolean;
}

/**
 * Classify a directory entry. Dirent types are not trusted on their own: OneDrive "files on
 * demand" placeholders are reparse points that readdir reports as symlinks, while lstat
 * correctly reports them as ordinary files/folders and reports only real symlinks and
 * junctions as links. Links are never followed.
 */
export function entryKind(abs: string, d: fs.Dirent): 'dir' | 'file' | 'link' | 'other' {
  if (!d.isSymbolicLink() && !d.isDirectory()) return d.isFile() ? 'file' : 'other';
  try {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) return 'link';
    if (st.isDirectory()) return 'dir';
    if (st.isFile()) return 'file';
    return 'other';
  } catch {
    return 'other';
  }
}

/**
 * Breadth-first directory walk that never follows symlinks/junctions (so it cannot leave the
 * tree it was pointed at) and tolerates unreadable folders.
 */
export function walk(root: string, opts: WalkOptions, onEntry: (e: WalkEntry) => void | 'stop'): void {
  const queue: { abs: string; rel: string; depth: number }[] = [{ abs: root, rel: '', depth: 0 }];
  let count = 0;
  const max = opts.maxEntries ?? 20000;
  while (queue.length) {
    const cur = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur.abs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of entries) {
      if (++count > max) return;
      const abs = path.join(cur.abs, d.name);
      const kind = entryKind(abs, d);
      if (kind === 'link' || kind === 'other') continue;
      const rel = cur.rel ? `${cur.rel}/${d.name}` : d.name;
      const isDir = kind === 'dir';
      if (isDir && opts.excludeDirs.has(d.name.toLowerCase())) continue;
      const r = onEntry({ abs, rel, name: d.name, depth: cur.depth + 1, isDir });
      if (r === 'stop') return;
      if (isDir && cur.depth + 1 < opts.maxDepth) {
        if (!opts.enterDir || opts.enterDir(abs, d.name, cur.depth + 1)) {
          queue.push({ abs, rel, depth: cur.depth + 1 });
        }
      }
    }
  }
}

export function lowerSet(list: string[]): Set<string> {
  return new Set(list.map((s) => s.toLowerCase()));
}

/** Read a text file with BOM-aware decoding (UTF-8, UTF-16 LE/BE). */
export function readText(abs: string): { text: string; encoding: 'utf8' | 'utf16le' | 'utf16be' } {
  const buf = fs.readFileSync(abs);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.subarray(2).toString('utf16le'), encoding: 'utf16le' };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return { text: swapped.toString('utf16le'), encoding: 'utf16be' };
  }
  return { text: buf.toString('utf8').replace(/^﻿/, ''), encoding: 'utf8' };
}
