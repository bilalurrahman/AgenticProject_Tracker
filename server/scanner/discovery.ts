// Project discovery: decides which folders under the root are actual software projects.
//
// Rules (also shown on the Settings page):
//  1. A folder is a project root when it contains a Git repository, a build/package manifest,
//     or source files at its top level.
//  2. A top-level folder without markers is searched deeper (up to the configured depth); every
//     project root found below it becomes a project, grouped under the top-level folder.
//  3. A folder sitting next to a ZIP of the same name ("X/" + "X.zip") is an extracted archive.
//     If it holds exactly one project, that project is tracked (noted as extracted); if it
//     holds several, the archive is tracked as a single "Archived source snapshot" entry.
//  4. Searching stops at the first project root — sub-folders of a project are components.
//  5. Empty folders and folders with no markers are reported as skipped, with the reason.

import fs from 'node:fs';
import path from 'node:path';
import type { Settings, SkippedFolder } from '../../shared/types.ts';
import { lowerSet, entryKind } from './fswalk.ts';

export interface DiscoveredProject {
  id: string;
  name: string;
  relPath: string;
  absPath: string;
  group?: string;
  isGit: boolean;
  archive: boolean;
  markers: string[];
  notes: string[];
}

const MANIFESTS = [
  'package.json', 'angular.json', 'requirements.txt', 'pyproject.toml', 'setup.py', 'Pipfile', 'go.mod',
  'Cargo.toml', 'pom.xml', 'build.gradle', 'composer.json', 'Gemfile', 'CMakeLists.txt', 'Makefile',
  'docker-compose.yml', 'deno.json',
];
const SOURCE_EXT = /\.(py|js|mjs|ts|cs|go|rs|java|php|rb|ps1|sh|ipynb)$/i;

export function slugify(rel: string): string {
  return rel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'project';
}

interface Entry {
  name: string;
  kind: 'dir' | 'file' | 'link' | 'other';
}

/** Directory listing with link-safe entry kinds (see entryKind). */
function listDir(abs: string): Entry[] {
  try {
    return fs.readdirSync(abs, { withFileTypes: true }).map((d) => ({ name: d.name, kind: entryKind(path.join(abs, d.name), d) }));
  } catch {
    return [];
  }
}

function isRealDir(abs: string): boolean {
  try {
    const st = fs.lstatSync(abs);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

/** Markers that make `abs` a project root, or an empty list. */
export function projectMarkers(abs: string): string[] {
  const entries = listDir(abs).filter((e) => e.kind !== 'link');
  const names = new Set(entries.map((e) => e.name));
  const markers: string[] = [];
  if (names.has('.git')) markers.push('Git repository');
  for (const m of MANIFESTS) if (names.has(m)) markers.push(m);
  for (const e of entries) {
    if (e.kind !== 'file') continue;
    if (/\.(sln|csproj)$/i.test(e.name)) {
      markers.push(e.name);
      break;
    }
  }
  if (!markers.length) {
    const src = entries.filter((e) => e.kind === 'file' && SOURCE_EXT.test(e.name));
    if (src.length) markers.push(`${src.length} source file(s) (${src.slice(0, 2).map((e) => e.name).join(', ')})`);
    else if (names.has('index.html')) markers.push('index.html');
  }
  return markers;
}

function hasContent(abs: string): boolean {
  return listDir(abs).some((e) => !e.name.startsWith('.') || e.name === '.git');
}

export function discoverProjects(settings: Settings): { projects: DiscoveredProject[]; skipped: SkippedFolder[] } {
  const root = settings.rootDir;
  const exclude = lowerSet(settings.excludeDirs);
  const excludedProjects = new Set(settings.excludeProjects.map((p) => p.replace(/\\/g, '/').toLowerCase()));
  const projects: DiscoveredProject[] = [];
  const skipped: SkippedFolder[] = [];

  for (const top of listDir(root)) {
    if (top.name.startsWith('.')) continue;
    if (top.kind === 'link') {
      skipped.push({ path: top.name, reason: 'Symbolic link or junction (not followed)' });
      continue;
    }
    if (top.kind !== 'dir') continue;
    const topAbs = path.join(root, top.name);
    if (exclude.has(top.name.toLowerCase())) continue;
    if (excludedProjects.has(top.name.toLowerCase())) {
      skipped.push({ path: top.name, reason: 'Excluded in Settings' });
      continue;
    }

    const markers = projectMarkers(topAbs);
    if (markers.length) {
      projects.push(make(top.name, top.name, topAbs, undefined, markers, false));
      continue;
    }
    if (!hasContent(topAbs)) {
      skipped.push({ path: top.name, reason: 'Empty folder' });
      continue;
    }

    // Search below for nested project roots.
    type Found = { rel: string; abs: string; markers: string[]; archive: boolean; zip?: string; contains?: string[] };
    const nested: Found[] = [];
    /** Project roots below `abs` (stopping at the first root on each branch). */
    const findRoots = (abs: string, rel: string, depth: number, out: Found[]) => {
      if (depth > settings.scanDepth) return;
      const kids = listDir(abs).filter((e) => e.kind === 'dir' && !e.name.startsWith('.') && !exclude.has(e.name.toLowerCase()));
      for (const k of kids) {
        const kAbs = path.join(abs, k.name);
        const kRel = `${rel}/${k.name}`;
        if (!isRealDir(kAbs)) continue;
        if (excludedProjects.has(kRel.toLowerCase())) {
          skipped.push({ path: kRel, reason: 'Excluded in Settings' });
          continue;
        }
        const m = projectMarkers(kAbs);
        if (m.length) {
          out.push({ rel: kRel, abs: kAbs, markers: m, archive: false });
          continue;
        }
        const zip = `${k.name}.zip`;
        if (fs.existsSync(path.join(abs, zip))) {
          // Extracted archive. One project inside (a typical "Download ZIP" of a repo) → that
          // project, noted as extracted. Several → one archive entry listing them.
          const inner: Found[] = [];
          findRoots(kAbs, kRel, depth + 1, inner);
          if (inner.length === 1) {
            out.push({ ...inner[0], zip });
          } else {
            out.push({
              rel: kRel,
              abs: kAbs,
              markers: [`${zip} alongside`, inner.length ? `${inner.length} projects inside` : 'no project markers inside'],
              archive: true,
              zip,
              contains: inner.map((i) => i.rel.slice(kRel.length + 1)),
            });
          }
          continue;
        }
        findRoots(kAbs, kRel, depth + 1, out);
      }
    };
    findRoots(topAbs, top.name, 1, nested);

    if (!nested.length) {
      skipped.push({ path: top.name, reason: 'No Git repository, manifest or source files found' });
      continue;
    }
    for (const n of nested) {
      const single = nested.length === 1;
      const name = single ? top.name : path.basename(n.rel);
      const p = make(name, n.rel, n.abs, single ? undefined : top.name, n.markers, n.archive);
      if (single) p.notes.push(`Project root is nested at ${n.rel}`);
      if (n.zip) p.notes.push(`Extracted from ${n.zip}${p.isGit ? '' : '; not a Git repository'}`);
      if (n.contains?.length) {
        p.notes.push(`Archive contains ${n.contains.length} project folder(s): ${n.contains.join(', ')}. They are not tracked individually; exclude the archive or move a project out to track it.`);
      }
      projects.push(p);
    }
  }

  projects.sort((a, b) => (a.group ?? a.name).localeCompare(b.group ?? b.name) || a.name.localeCompare(b.name));
  return { projects, skipped };

  function make(name: string, rel: string, abs: string, group: string | undefined, markers: string[], archive: boolean): DiscoveredProject {
    return {
      id: slugify(rel),
      name,
      relPath: rel,
      absPath: abs,
      group,
      isGit: fs.existsSync(path.join(abs, '.git')),
      archive,
      markers,
      notes: [],
    };
  }
}
