import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.ts';

type Level = 'debug' | 'info' | 'warn' | 'error';
const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const LOG_DIR = path.join(DATA_DIR, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'tracker.log');
const MAX_LOG_BYTES = 2 * 1024 * 1024;

const minLevel: Level = (process.env.LOG_LEVEL as Level) in LEVELS ? (process.env.LOG_LEVEL as Level) : 'info';
let fileReady = false;

function ensureFile(): void {
  if (fileReady) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    // Simple size-based rotation: keep one previous file.
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > MAX_LOG_BYTES) {
      fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    }
    fileReady = true;
  } catch {
    // Logging must never crash the app.
  }
}

function write(level: Level, msg: string, meta?: unknown): void {
  if (LEVELS[level] < LEVELS[minLevel]) return;
  const ts = new Date().toISOString();
  let line = `${ts} ${level.toUpperCase().padEnd(5)} ${msg}`;
  if (meta !== undefined) {
    try {
      line += ' ' + (meta instanceof Error ? meta.stack ?? meta.message : JSON.stringify(meta));
    } catch {
      line += ' [unserialisable meta]';
    }
  }
  const out = level === 'error' || level === 'warn' ? console.error : console.log;
  out(line);
  ensureFile();
  if (fileReady) {
    try {
      fs.appendFileSync(LOG_FILE, line + '\n');
    } catch {
      /* ignore */
    }
  }
}

export const log = {
  debug: (m: string, meta?: unknown) => write('debug', m, meta),
  info: (m: string, meta?: unknown) => write('info', m, meta),
  warn: (m: string, meta?: unknown) => write('warn', m, meta),
  error: (m: string, meta?: unknown) => write('error', m, meta),
  file: LOG_FILE,
};
