import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

export class AccessError extends Error {
  status = 403;
}

const isWin = process.platform === 'win32';

function norm(p: string): string {
  const r = path.resolve(p);
  return isWin ? r.toLowerCase() : r;
}

/** True when `child` is `parent` itself or lies inside it (pure path comparison). */
export function isInside(parent: string, child: string): boolean {
  const p = norm(parent);
  const c = norm(child);
  if (c === p) return true;
  const rel = path.relative(p, c);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Resolve a user-supplied relative path against `root`, refusing anything that escapes it —
 * `..` segments, absolute paths, drive letters, NUL bytes, and symlinks/junctions whose real
 * target lies outside the root.
 */
export function resolveInsideRoot(root: string, relPath: string): string {
  if (typeof relPath !== 'string' || relPath.length === 0 || relPath.length > 1024) {
    throw new AccessError('Invalid path');
  }
  if (relPath.includes('\0')) throw new AccessError('Invalid path');
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath) || relPath.startsWith('\\\\')) {
    throw new AccessError('Absolute paths are not allowed');
  }
  const segments = relPath.split(/[\\/]+/);
  if (segments.some((s) => s === '..')) throw new AccessError('Path traversal is not allowed');

  const resolved = path.resolve(root, relPath);
  if (!isInside(root, resolved)) throw new AccessError('Path is outside the configured root');

  // Follow symlinks/junctions: the real location must still be inside the real root.
  if (fs.existsSync(resolved)) {
    const realRoot = fs.realpathSync.native(root);
    const realTarget = fs.realpathSync.native(resolved);
    if (!isInside(realRoot, realTarget)) throw new AccessError('Path resolves outside the configured root');
  }
  return resolved;
}

/** Only Markdown files may be read for display or written back. */
export function assertMarkdown(file: string): void {
  if (!/\.(md|markdown)$/i.test(file)) throw new AccessError('Only Markdown files are accessible');
}

/**
 * Reject requests whose Host header is not loopback. Combined with binding to 127.0.0.1 this
 * blocks DNS-rebinding attacks from web pages trying to reach the local API.
 */
export function hostGuard(allowedPort: number) {
  const allowed = new Set([
    `localhost:${allowedPort}`,
    `127.0.0.1:${allowedPort}`,
    `[::1]:${allowedPort}`,
    // Vite dev server proxies with its own host; allow the conventional dev port too.
    'localhost:5173',
    '127.0.0.1:5173',
  ]);
  return (req: Request, res: Response, next: NextFunction) => {
    const host = (req.headers.host ?? '').toLowerCase();
    if (!allowed.has(host)) {
      res.status(403).json({ error: 'Forbidden host' });
      return;
    }
    next();
  };
}

/**
 * State-changing requests must carry a custom header. Browsers cannot attach it cross-origin
 * without a CORS preflight, which this server never approves — a simple CSRF guard.
 */
export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.headers['x-tracker-client'] !== '1') {
    res.status(403).json({ error: 'Missing client header' });
    return;
  }
  const ct = String(req.headers['content-type'] ?? '');
  if (req.method !== 'DELETE' && !ct.startsWith('application/json')) {
    res.status(415).json({ error: 'JSON body required' });
    return;
  }
  next();
}
