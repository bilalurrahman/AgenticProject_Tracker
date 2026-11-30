// `npm run scan` — runs a full scan from the command line and prints an inventory.
// Useful to validate discovery and parsing without starting the dashboard.
// `npm run scan -- --json` prints the full snapshot as JSON.
// `npm run scan -- --tasks <projectId>` lists that project's parsed tasks.

import { scanAll } from './portfolio.ts';

const args = process.argv.slice(2);
const snap = await scanAll('cli');

if (args.includes('--json')) {
  process.stdout.write(JSON.stringify(snap, null, 2));
  process.exit(0);
}

const ti = args.indexOf('--tasks');
if (ti >= 0) {
  const p = snap.projects.find((x) => x.id === args[ti + 1]);
  if (!p) {
    console.error('Unknown project id. Known:', snap.projects.map((x) => x.id).join(', '));
    process.exit(1);
  }
  for (const t of p.tasks) {
    console.log(`[${t.status.padEnd(11)}] ${t.priority.padEnd(8)} ${t.title.slice(0, 90)}  — ${t.source?.file}:${t.source?.line}  (${t.evidence})`);
  }
  console.log(`\nMilestones:`);
  for (const m of p.milestones) console.log(`  ${m.name} — ${m.status} ${m.progress ?? '—'}% (${m.progressBasis})`);
  console.log(`\nIssues:`);
  for (const i of p.issues) console.log(`  ${i.title.slice(0, 100)} — ${i.source.file}:${i.source.line}`);
  process.exit(0);
}

console.log(`Root: ${snap.rootDir}`);
console.log(`Scanned in ${snap.durationMs} ms\n`);
for (const p of snap.projects) {
  const g = p.git;
  const dirty = g.staged + g.modified + g.deleted + g.untracked + g.conflicted;
  console.log(`■ ${p.group ? p.group + ' / ' : ''}${p.name}  (${p.relPath})  id=${p.id}`);
  console.log(`  type: ${p.type} | stack: ${p.stack.join(', ') || '—'}`);
  console.log(`  status: ${p.status} — ${p.statusReason}`);
  console.log(`  git: ${g.isRepo ? `${g.branch} ${g.upstream ? `↔ ${g.upstream} +${g.ahead}/-${g.behind}` : '(no upstream)'} | ${dirty} changed | last: ${g.lastCommit?.date.slice(0, 10)} ${g.lastCommit?.subject.slice(0, 50)}` : 'not a repository'}${g.error ? ' | ERROR ' + g.error : ''}`);
  console.log(`  docs: ${p.docs.length} (${p.docs.filter((d) => d.isProgressDoc).length} progress) | tasks: ${p.counts.total} (done ${p.counts.done}, prog ${p.counts.in_progress}, todo ${p.counts.todo}, backlog ${p.counts.backlog}, blocked ${p.counts.blocked}) | progress: ${p.progress ?? '—'}% | milestones: ${p.milestones.length} | issues: ${p.issues.length}`);
  console.log(`  health: ${p.health.status} — ${p.health.summary}`);
  if (p.discrepancies.length) console.log(`  discrepancies: ${p.discrepancies.map((d) => d.kind).join('; ')}`);
  console.log(`  description: ${(p.description ?? 'Not documented').slice(0, 120)}${p.descriptionSource ? ` [${p.descriptionSource}]` : ''}`);
  console.log('');
}
console.log('Skipped folders:');
for (const s of snap.skipped) console.log(`  ${s.path} — ${s.reason}`);
if (snap.errors.length) console.log('\nErrors:\n  ' + snap.errors.join('\n  '));
