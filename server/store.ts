import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.ts';
import { log } from './logger.ts';

/**
 * Tiny JSON persistence for dashboard-owned data. Writes are atomic (temp file + rename) so a
 * crash mid-write can never leave a half-written state file behind.
 */
export function readJson<T>(name: string, fallback: T): T {
  const file = path.join(DATA_DIR, name);
  try {
    if (!fs.existsSync(file)) return fallback;
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    log.warn(`Could not read ${name}; using defaults`, err);
    // Keep the unreadable file for inspection instead of silently overwriting it later.
    try {
      fs.copyFileSync(file, file + `.corrupt-${Date.now()}`);
    } catch {
      /* ignore */
    }
    return fallback;
  }
}

export function writeJson(name: string, data: unknown, pretty = true): void {
  const file = path.join(DATA_DIR, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

export function ensureDataDir(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
