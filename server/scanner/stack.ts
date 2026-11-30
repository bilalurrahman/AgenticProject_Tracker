// Technology-stack and project-type detection. Manifests are read as data (JSON.parse / regex);
// nothing from a scanned project is ever executed or required.

import fs from 'node:fs';
import path from 'node:path';
import { walk, lowerSet } from './fswalk.ts';

export interface StackResult {
  stack: string[];
  type: string;
  typeReason: string;
  packageDescription?: string;
}

const NPM_MAP: [RegExp, string][] = [
  [/^@angular\/core$/, 'Angular'],
  [/^react$/, 'React'],
  [/^vue$/, 'Vue'],
  [/^svelte$/, 'Svelte'],
  [/^next$/, 'Next.js'],
  [/^nuxt$/, 'Nuxt'],
  [/^vite$/, 'Vite'],
  [/^express$/, 'Express'],
  [/^fastify$/, 'Fastify'],
  [/^@nestjs\/core$/, 'NestJS'],
  [/^electron$/, 'Electron'],
  [/^tailwindcss$/, 'Tailwind CSS'],
  [/^@ngrx\/store$/, 'NgRx'],
  [/^typescript$/, 'TypeScript'],
  [/^jest$/, 'Jest'],
  [/^vitest$/, 'Vitest'],
  [/^@playwright\/test$/, 'Playwright'],
  [/^karma$/, 'Karma'],
  [/^mongoose$|^mongodb$/, 'MongoDB'],
  [/^mysql2?$/, 'MySQL'],
  [/^pg$/, 'PostgreSQL'],
  [/^mssql$|^tedious$/, 'SQL Server'],
  [/^sequelize$/, 'Sequelize'],
  [/^three$/, 'three.js'],
  [/^d3$/, 'D3'],
  [/^socket\.io$/, 'Socket.IO'],
  [/^@angular\/material$/, 'Angular Material'],
  [/^primeng$/, 'PrimeNG'],
  [/^bootstrap$/, 'Bootstrap'],
  [/^redux$|^@reduxjs\/toolkit$/, 'Redux'],
  [/^recharts$|^chart\.js$|^echarts$|^apexcharts$/, 'Charts'],
  [/^@ckeditor\//, 'CKEditor'],
  [/^jsonwebtoken$/, 'JWT'],
];

const NUGET_MAP: [RegExp, string][] = [
  [/^Dapper$/i, 'Dapper'],
  [/^MediatR$/i, 'MediatR'],
  [/^Microsoft\.EntityFrameworkCore/i, 'EF Core'],
  [/^Hangfire/i, 'Hangfire'],
  [/^Serilog/i, 'Serilog'],
  [/^FluentValidation/i, 'FluentValidation'],
  [/^Swashbuckle|^Microsoft\.AspNetCore\.OpenApi/i, 'OpenAPI'],
  [/^OpenTelemetry/i, 'OpenTelemetry'],
  [/^xunit/i, 'xUnit'],
  [/^NUnit/i, 'NUnit'],
  [/^Microsoft\.Data\.SqlClient|^System\.Data\.SqlClient/i, 'SQL Server'],
  [/^Npgsql/i, 'PostgreSQL'],
  [/^RabbitMQ|^MassTransit/i, 'RabbitMQ'],
  [/^Yarp/i, 'YARP'],
  [/^QuestPDF|^PdfSharp|^iText/i, 'PDF generation'],
  [/^Microsoft\.AspNetCore\.Authentication\.JwtBearer|^IdentityServer|^Duende/i, 'JWT auth'],
  [/^AutoMapper/i, 'AutoMapper'],
  [/^Polly/i, 'Polly'],
];

const PY_MAP: [RegExp, string][] = [
  [/^fastapi\b/i, 'FastAPI'],
  [/^flask\b/i, 'Flask'],
  [/^django\b/i, 'Django'],
  [/^sqlalchemy\b/i, 'SQLAlchemy'],
  [/^pandas\b/i, 'pandas'],
  [/^numpy\b/i, 'NumPy'],
  [/^requests\b/i, 'requests'],
  [/^selenium\b/i, 'Selenium'],
  [/^uvicorn\b/i, 'Uvicorn'],
  [/^pydantic\b/i, 'Pydantic'],
  [/^pymongo\b|^motor\b/i, 'MongoDB'],
  [/^psycopg/i, 'PostgreSQL'],
  [/^pyodbc|^pymssql/i, 'SQL Server'],
];

const MANIFEST_NAMES = new Set([
  'package.json', 'angular.json', 'requirements.txt', 'pyproject.toml', 'setup.py', 'pipfile',
  'go.mod', 'cargo.toml', 'pom.xml', 'build.gradle', 'composer.json', 'gemfile', 'docker-compose.yml',
  'docker-compose.yaml', 'dockerfile', 'web.config', 'azure-pipelines.yml', 'global.json',
]);

function safeJson(abs: string): Record<string, unknown> | null {
  try {
    const st = fs.statSync(abs);
    if (st.size > 2_000_000) return null;
    return JSON.parse(fs.readFileSync(abs, 'utf8').replace(/^﻿/, '')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function safeText(abs: string, max = 400_000): string {
  try {
    if (fs.statSync(abs).size > max) return '';
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return '';
  }
}

export function detectStack(projectAbs: string, excludeDirs: string[]): StackResult {
  const found = new Set<string>();
  const signals: string[] = [];
  let frontend = false;
  let backend = false;
  let staticSite = false;
  let script = false;
  let dotnetWeb = false;
  let dotnetAny = false;
  let packageDescription: string | undefined;
  let pyFiles = 0;
  let htmlAtRoot = false;
  let csprojCount = 0;
  const angularVersions = new Set<string>();
  const netVersions = new Set<string>();

  const add = (label: string) => found.add(label);

  walk(projectAbs, { maxDepth: 4, excludeDirs: lowerSet(excludeDirs), maxEntries: 15000 }, (e) => {
    if (e.isDir) {
      if (e.name === '.github' && e.depth === 1) add('GitHub Actions');
      return;
    }
    const lname = e.name.toLowerCase();
    const ext = path.extname(lname);
    if (ext === '.py') {
      pyFiles++;
      if (e.depth === 1) script = true;
    }
    if (e.depth === 1 && ext === '.html') htmlAtRoot = true;
    if (ext === '.sql' && !found.has('SQL')) add('SQL');
    if (ext === '.csproj') {
      csprojCount++;
      dotnetAny = true;
      const xml = safeText(e.abs);
      const tf = xml.match(/<TargetFrameworks?>([^<]+)</i);
      if (tf) {
        for (const f of tf[1].split(';')) {
          const m = f.trim().match(/^net(\d+)\.(\d+)$/i);
          if (m) netVersions.add(`.NET ${m[1]}`);
          else if (/^netcoreapp/i.test(f)) netVersions.add('.NET Core');
          else if (/^net4/i.test(f)) netVersions.add('.NET Framework');
        }
      }
      if (/Sdk="Microsoft\.NET\.Sdk\.Web"/i.test(xml)) {
        dotnetWeb = true;
        backend = true;
      }
      for (const m of xml.matchAll(/<PackageReference\s+Include="([^"]+)"/gi)) {
        for (const [re, label] of NUGET_MAP) if (re.test(m[1])) add(label);
      }
      return;
    }
    if (ext === '.sln') {
      dotnetAny = true;
      return;
    }
    if (!MANIFEST_NAMES.has(lname)) return;
    switch (lname) {
      case 'package.json': {
        const pkg = safeJson(e.abs);
        if (!pkg) return;
        if (e.depth === 1 && typeof pkg.description === 'string' && pkg.description.trim()) {
          packageDescription = pkg.description.trim().slice(0, 300);
        }
        const deps = { ...(pkg.dependencies as object), ...(pkg.devDependencies as object) } as Record<string, string>;
        add('Node.js');
        for (const name of Object.keys(deps ?? {})) {
          for (const [re, label] of NPM_MAP) {
            if (re.test(name)) {
              add(label);
              if (label === 'Angular') {
                const v = String(deps[name]).match(/(\d+)/);
                if (v) angularVersions.add(v[1]);
              }
            }
          }
        }
        if (['Angular', 'React', 'Vue', 'Svelte', 'Next.js', 'Nuxt'].some((f) => found.has(f))) frontend = true;
        if (['Express', 'Fastify', 'NestJS'].some((f) => found.has(f))) backend = true;
        break;
      }
      case 'angular.json':
        add('Angular');
        frontend = true;
        break;
      case 'requirements.txt':
      case 'pipfile': {
        add('Python');
        for (const line of safeText(e.abs).split(/\r?\n/)) {
          for (const [re, label] of PY_MAP) if (re.test(line.trim())) add(label);
        }
        if (found.has('FastAPI') || found.has('Flask') || found.has('Django')) backend = true;
        break;
      }
      case 'pyproject.toml':
      case 'setup.py': {
        add('Python');
        const txt = safeText(e.abs);
        for (const [re, label] of PY_MAP) if (new RegExp(re.source.replace('^', '["\\s]'), 'im').test(txt)) add(label);
        break;
      }
      case 'go.mod':
        add('Go');
        break;
      case 'cargo.toml':
        add('Rust');
        break;
      case 'pom.xml':
      case 'build.gradle':
        add('Java');
        break;
      case 'composer.json':
        add('PHP');
        break;
      case 'gemfile':
        add('Ruby');
        break;
      case 'docker-compose.yml':
      case 'docker-compose.yaml':
      case 'dockerfile':
        add('Docker');
        break;
      case 'web.config':
        add('IIS');
        break;
      case 'azure-pipelines.yml':
        add('Azure Pipelines');
        break;
      default:
        break;
    }
  });

  if (pyFiles > 0) add('Python');
  if (dotnetAny) {
    if (netVersions.size) for (const v of netVersions) add(v);
    else add('.NET');
    if (dotnetWeb) add('ASP.NET Core');
  }
  if (angularVersions.size) {
    found.delete('Angular');
    const max = Math.max(...[...angularVersions].map(Number));
    add(`Angular ${max}`);
  }
  let vanillaApp = false;
  if (htmlAtRoot && !frontend) {
    if (found.has('Node.js')) {
      // index.html + package.json tooling (e.g. a Vite or plain-ES-module app) without a framework.
      vanillaApp = true;
      add('Vanilla JS');
    } else {
      staticSite = true;
      add('HTML/CSS/JS');
    }
  }
  // "Node.js" only means "has a package.json" for framework front-ends; keep it when Node is the
  // runtime (a server framework, or no front-end framework at all).
  if (frontend && !['Express', 'Fastify', 'NestJS', 'Electron'].some((f) => found.has(f))) found.delete('Node.js');

  // Ordering: languages/frameworks first, then the rest alphabetically.
  const primary = ['Angular', 'React', 'Vue', 'Svelte', 'Next.js', 'ASP.NET Core', '.NET', 'Node.js', 'Python', 'FastAPI', 'Express', 'TypeScript', 'HTML/CSS/JS'];
  const stack = [...found].sort((a, b) => {
    const ia = primary.findIndex((p) => a.startsWith(p));
    const ib = primary.findIndex((p) => b.startsWith(p));
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });

  let type = 'Unknown';
  if (frontend && (backend || dotnetWeb)) {
    type = 'Full-stack web app';
    signals.push('frontend framework + backend service');
  } else if (frontend) {
    type = 'Web frontend';
    signals.push('frontend framework, no backend found');
  } else if (vanillaApp && !backend) {
    type = 'Web frontend';
    signals.push('index.html with package.json tooling, no framework');
  } else if (backend || dotnetWeb) {
    type = 'API / backend service';
    signals.push(dotnetWeb ? 'ASP.NET Core web project' : 'server framework dependency');
  } else if (staticSite) {
    type = 'Static website';
    signals.push('HTML at the project root, no framework');
  } else if (dotnetAny) {
    type = '.NET application';
    signals.push(`${csprojCount} .csproj file(s), none web`);
  } else if (script || pyFiles > 0) {
    type = 'Script / automation';
    signals.push(`${pyFiles} Python file(s), no framework`);
  } else if (found.has('Node.js')) {
    type = 'Node.js project';
    signals.push('package.json without a recognised framework');
  }
  if (type === 'Unknown') signals.push('no recognised manifest or source files');

  return { stack, type, typeReason: `Detected from ${signals.join('; ')}`, packageDescription };
}
