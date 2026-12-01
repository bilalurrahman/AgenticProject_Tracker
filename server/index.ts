import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { apiRouter, type Scheduler } from './routes.ts';
import { csrfGuard, hostGuard } from './safety.ts';
import { getSettings } from './config.ts';
import { getSnapshot, scanAll } from './portfolio.ts';
import { getUsage } from './usage.ts';
import { ensureDataDir } from './store.ts';
import { gitAvailable } from './scanner/git.ts';
import { log } from './logger.ts';
import { DIST_DIR } from './paths.ts';

const PORT = Number(process.env.PORT ?? 4310);
// Loopback only: the dashboard is never reachable from other machines.
const HOST = '127.0.0.1';

ensureDataDir();

// ---- Auto-refresh scheduler (interval comes from Settings; 0 disables it).
let lastAuto = Date.now();
const scheduler: Scheduler = {
  nextScanAt() {
    const m = getSettings().autoRefreshMinutes;
    return m > 0 ? new Date(lastAuto + m * 60_000).toISOString() : undefined;
  },
  reset() {
    lastAuto = Date.now();
  },
};
setInterval(() => {
  const m = getSettings().autoRefreshMinutes;
  if (m > 0 && Date.now() - lastAuto >= m * 60_000) {
    lastAuto = Date.now();
    scanAll('auto refresh').catch(() => undefined);
  }
}, 20_000).unref();

const app = express();
app.disable('x-powered-by');
app.use(hostGuard(PORT));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  next();
});
app.use('/api', express.json({ limit: '200kb' }), csrfGuard, apiRouter(scheduler));

if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  app.use(express.static(DIST_DIR, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
} else {
  app.get('/', (_req, res) =>
    res
      .type('text')
      .send('Project Tracker API is running. Build the UI with "npm run build", or use "npm run dev" and open http://localhost:5173.'),
  );
}

const server = app.listen(PORT, HOST, async () => {
  log.info(`Project Tracker listening on http://localhost:${PORT} (root: ${getSettings().rootDir})`);
  const git = await gitAvailable();
  if (!git) log.warn('git was not found on PATH — Git information will be unavailable');
  else log.info(`Using ${git}`);
  // Warm the caches (cached scan if present, else a first scan, then token usage) without
  // blocking startup.
  getSnapshot()
    .then((s) => getUsage(s.projects, s.rootDir))
    .catch((e) => log.error('Initial scan failed', e));
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') log.error(`Port ${PORT} is already in use. Set PORT to another value.`);
  else log.error('Server error', err);
  process.exit(1);
});
