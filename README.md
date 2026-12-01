# Project Tracker

A local-first command center for every software project under one folder. It discovers the
projects, reads their Markdown documentation and Git state, and turns them into a portfolio
dashboard: progress, tasks, Kanban, roadmaps, health, activity.

It reads; it does not write. Project files change only when you explicitly confirm a previewed
checkbox update. Git is used read-only. Nothing leaves your machine.

![The Portfolio dashboard: project and task totals, overall progress with projects ranked by it, and projects that need attention](docs/dashboard.png)

*The dashboard on a demo folder of made-up projects.*

## Quick start (Windows)

Requires **Node.js 20+** and **Git** on `PATH`.

Double-click `start-dashboard.cmd`, or:

```powershell
npm install
npm run build
npm start
```

Open <http://localhost:4310>. The first start scans every project (about 10–20 seconds on
OneDrive). Later starts load the cached scan instantly and rescan in the background on the
auto-refresh schedule.

Development mode (hot reload for the UI and the API):

```powershell
npm run dev
```

Then open <http://localhost:5173>.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Parser, safety, Git-parsing, token-usage and end-to-end write-back tests (Vitest) |
| `npm run scan` | Scan from the command line and print an inventory (`-- --json` for everything, `-- --tasks <projectId>` for one project's tasks) |
| `npm run typecheck` | Type-check the server and the UI |

## Configuration

Most settings are on the **Settings** page and are saved to `data/settings.json`.

| Setting | Default | Notes |
|---|---|---|
| Projects root | the folder containing this app | Or set the `PROJECT_ROOT` environment variable |
| Search depth | 4 | How deep to look for nested projects under a top-level folder |
| Automatic refresh | 15 minutes | 0 disables it. **Refresh** in the top bar always works |
| Skipped folders | `node_modules`, `.git`, `dist`, `bin`, `obj`, `venv`… | Never descended into |
| Folders whose docs are ignored | `samples`, `fixtures`, `seed`, `archive`… | Markdown here is reference content, not project status |
| Excluded projects | none | Relative paths, e.g. `Apps` |
| Thresholds | see *Status & health* below | All configurable |
| Token usage | on, reading `~/.claude/projects` | Claude Code's transcripts folder. `CLAUDE_CONFIG_DIR` moves the default |

Environment variables: `PORT` (default `4310`), `PROJECT_ROOT`, `TRACKER_DATA_DIR` (default
`./data`), `LOG_LEVEL` (`debug` · `info` · `warn` · `error`).

## What you get

- **Portfolio Dashboard.** Nine clickable figures in two rows, Projects and Tasks (each opens
  the matching filtered list).
  Overall progress with projects ranked by it. Projects needing attention. Project, task and
  health distributions. Active projects with commit sparklines. Priority tasks, recent
  updates, blocked tasks, upcoming milestones and recent completions.
- **Projects.** Cards or a table showing description, stack, status, progress, done/total
  tasks, branch, working tree, last activity, next task and priority. Filter by status,
  health and technology; search; sort.
- **Project detail.** A header with status and priority you can set by hand, Git state and
  the last commit. Tabs:
  - **Overview:** recommended next tasks, health rules, doc-vs-Git discrepancies, known
    issues, detection notes.
  - **Tasks:** List, Kanban or Progress view, with search, filters and sorting, plus *Add
    task*.
  - **Roadmap:** milestones with progress and linked tasks.
  - **Git:** branches, ahead/behind, changed files, recent commits.
  - **Documentation:** every doc, its role, task count, last change and Git state.
- **All Tasks.** Tasks from every project, with search and filters (project, status,
  priority, technology, category, changed-in-dashboard), sorted by priority, project, status,
  recency or document order. Dedicated panels: high priority, tackle next, blocked, recently
  completed. *Overdue* appears only when docs carry due dates.
- **Kanban.** Backlog · To do · In progress · Blocked · Done, across all projects, with drag
  and drop.
- **Roadmaps.** Every documented milestone. Projects without one are listed as such, and
  nothing is invented for them.
- **Project Health.** Healthy / Needs attention / Stale / Blocked, with the exact rules that
  fired. Also lists doc-vs-Git discrepancies.
- **Activity.** A 12-week commit heatmap, plus a timeline of commits, doc updates, dated
  completions and dashboard changes.
- **Token usage.** Claude Code tokens and estimated cost per project, read from Claude
  Code's session transcripts on this machine: totals split into input, cache write, cache read
  and output, the cost of each, tokens or cost per week for the last 26 weeks, usage by model,
  the largest sessions, and usage that ran outside any tracked project. Each project also
  gets a *Token usage* tab with its weekly chart, cost breakdown and session list. See the
  [screenshot](#how-token-usage-is-counted).
- **Settings.** Root, depth, refresh interval, exclusions and thresholds. Also shows the
  discovery report (every folder: tracked or skipped, and why), the parsing rules, and your
  local data.

Global search: **Ctrl+K**. Dark theme by default; light theme from the top bar.

## How projects are discovered

1. A folder is a project when it contains a Git repository, a manifest (`package.json`,
   `*.sln`, `*.csproj`, `angular.json`, `requirements.txt`, `pyproject.toml`, `go.mod`…), or
   source files at its top level.
2. A top-level folder with none of those is searched deeper. Projects found there are listed
   under the folder as a group (e.g. `ClientWork / api-service`).
3. A folder sitting next to a ZIP of the same name (`X/` + `X.zip`) is an extracted archive.
   If it holds one project, that project is tracked and noted as extracted. If it holds
   several, the archive is tracked as one *Archived source snapshot* that lists them.
4. Sub-folders of a project are components, not separate projects.
5. Empty folders and folders without markers are reported as skipped, with the reason.

Technology stack and project type are read from manifests as data (`package.json`
dependencies, `.csproj` target frameworks and packages, `requirements.txt`…). Nothing from a
scanned project is executed.

## How documentation becomes tasks

Every `.md` file in a project is read, except those in ignored folders. An item becomes a
task only when the document marks it as one. Each task records the rule that set its status
(shown as *How it was read* in the task panel) and links to its source line.

| Signal | Result |
|---|---|
| `- [ ]` · `- [x]` · `- [~]`/`- [/]` · `- [!]` · `- [-]` | to do · done · in progress · blocked · ignored (cancelled) |
| Item under a heading like *TODO, Next steps, Remaining, What is left, Before first deployment, Pending, Current priority order* | To do |
| … *Backlog, Not built yet, Deferred, Roadmap, Ideas, Open, Follow-ups* | Backlog |
| … *In progress, WIP, Ongoing* | In progress |
| … *Blocked, Waiting on, Open items for the client, On hold* | Blocked |
| … *Done, Completed, Done (earlier), (done in this build)* | Done |
| Heading `## Done — <title>` / `## <title> (in progress, date)` | The heading itself is a task; its `**Done:**` / `**Open:**` bullets become sub-tasks |
| `~~struck through~~`, `✅`, `**Done 2026-08-20**`, `Fixed <date>` on an item | Done |
| Table with a *Status/State/Progress* column | One task per row, status read from the cell's lead word (Done, Usable, Verified, Partial, Pilot, Blocked, Planned, ✅, 🟡…) |
| Table with a *Gap / Remaining / Next / Open* column | Each non-empty cell becomes a to-do (parts already marked ✅ are dropped) |
| Plan table keyed by IDs (`R1`, `T-12`) with *Effort/Depends* columns and no status column | Status comes from a marker next to the same ID elsewhere in the file ("R3 done ✅", "R8 partial"); *Depends* becomes dependencies |
| *Milestones* / *Phase* tables, or `M1`, `Phase 2`, `v1.2` rows | Milestones; progress from "7 of 7", a Done status, or linked tasks |
| *Known gaps / issues / limitations / Gotchas / Open questions* | Known issues (resolved items are dropped) |
| *Deliberate omissions, Out of scope, Non-goals, Glossary* | Ignored |

Rules that keep the numbers honest:

- **Priority is never guessed.** It comes only from `P0`–`P3`, `Tier 1`–`4`,
  `priority: high`, `[high]` or a priority column. Otherwise it shows *Not set*.
- **No tasks means no percentage.** Progress shows *—*, never 0%.
- **Context limits.** Guides, runbooks and test-case documents contribute only checkboxes
  and known issues. Changelog bullets are history, not tasks. Code blocks are skipped.
- **Unclear headings don't inherit.** An unclassified heading takes its parent's meaning
  only if it is a short grouping label (`Frontend`, `P1`, `Phase 2`) or the whole file is a
  TODO/ROADMAP.

To make a project's status read perfectly, keep a `TODO.md` or `ROADMAP.md` with checkboxes,
or use the headings above.

## Status & health

**Project status** is derived, with the reason shown. You can also set it by hand.

| Status | Rule (default thresholds) |
|---|---|
| Active | Activity (latest commit on any local branch, or uncommitted file edits) within **60** days |
| On hold | No activity for more than 60 days |
| Archived | No activity for more than **365** days |
| Completed | Docs say "complete/done" with no open tasks, or every documented task is done and the project is inactive |
| Unknown | No Git history and no file dates |

**Health** comes from transparent rules:

| Health | When |
|---|---|
| Blocked | An open task is documented as blocked or waiting on others |
| Stale | Open tasks **and** no activity for more than **90** days. Projects you mark On hold, Archived or Completed are exempt |
| Needs attention | Any warning rule fires (see below) |
| Healthy | No warning rule fires |

The warning rules are:

- **Large backlog:** 30 or more open tasks.
- **No next step:** an active project with no open tasks in its docs.
- **Thin README:** missing, or under 5 lines.
- **Stale docs:** the newest progress doc is more than **45** days older than the latest
  commit.
- **Ageing changes:** uncommitted changes older than **14** days.
- **Git error:** Git could not be read.

"No recent commits" is only an informational note. Inactivity alone never makes a project
unhealthy.

**Docs vs Git discrepancies** are flagged when:

- progress docs lag the code;
- a dated status ("as of 2026-09-06") is old;
- doc files are modified or untracked;
- a doc says "nothing is uncommitted" while Git disagrees;
- a doc says "paused" but there are later commits;
- every documented task is done but commits continue;
- there are unpushed commits.

## How token usage is counted

![The Token usage page: tokens and estimated cost split by type, sessions and API calls, estimated cost per week for 26 weeks, and projects ranked by cost](docs/usage.png)

*The Token usage page on made-up projects and sessions, showing estimated cost.*

Claude Code writes one JSONL transcript per session, plus one per subagent, under
`~/.claude/projects`. Every API response in it records its token usage, the model, the time and
the folder the session ran in.

- **Each response counts once.** One response is written as several records, and early
  records carry a partial output count, so the largest value of each field is kept.
  Resumed sessions repeat earlier responses in a new file; those are counted once too.
- **Sessions include their subagents.** Subagent transcripts carry their parent's session ID.
- **Usage belongs to the folder the session ran in.** That is the deepest tracked project
  containing it, or the one project inside a wrapper folder. Anything else is listed by
  folder, with the reason: outside the projects root, not a tracked project, or a folder
  above several projects.
- **Totals include cache reads.** Every request sends the conversation so far again, mostly
  served from the prompt cache, so cache reads usually make up most of the total. Output
  tokens are shown on their own.
- **Cost is an estimate at Anthropic API list prices.** Each response is priced with its
  model's own rates for input, 5-minute and 1-hour cache writes, cache reads and output
  ([pricing](https://platform.claude.com/docs/en/about-claude/pricing), as of 2026-12-01, in
  `server/pricing.ts`). Fast mode doubles the price, US-only inference adds 10%, Claude
  Haiku 5.5 prompts over 100K tokens use its higher prices, and web searches add $10 per
  1,000. On a Claude Pro or Max plan you are not billed per token, so the figure is what the
  same usage would cost on the API. A model with no known price is listed and left out of the
  cost.
- **Fast after the first read.** The first read of a large transcripts folder takes a few
  seconds. The counts are cached in `data/usage-cache.json`, and later reads only parse
  what was appended to each transcript.

## Changing task status, and writing back

- Moving a card or changing a status saves an **override** in `data/state.json`. The
  original documentation status stays visible ("Documentation says *To do*"), and **Revert**
  restores it.
- **Write-back** is available only for Markdown checkboxes, because flipping `[ ]`/`[x]` is
  the one edit that cannot change surrounding prose. It works like this:
  1. **Preview change** shows the exact line before and after.
  2. **Write to file** applies it, but only if the file's SHA-256 still matches the preview.
     A file edited in the meantime is never overwritten.
  3. The original file is copied to `data/backups/` first.
  4. Only UTF-8 Markdown inside the projects root can be written.
- Tasks added in the dashboard live only in `data/state.json`.

## Security model

- **Loopback only.** The server binds to `127.0.0.1`, rejects foreign `Host` headers
  (DNS-rebinding guard), and requires a custom header on every state-changing request (CSRF
  guard). A strict Content-Security-Policy is sent.
- **Contained file access.** Paths are confined to the configured root: `..`, absolute
  paths, UNC paths and NUL bytes are refused. Real paths are checked, so symlinks and
  junctions cannot escape, and walks never follow links. OneDrive "files on demand"
  placeholders are handled correctly.
- **Restricted document reads.** Only Markdown files the scanner itself listed can be
  opened, and they are shown as plain text, never rendered as HTML.
- **Read-only Git.** Git runs through `execFile` without a shell, from an allow-list
  (`status`, `log`, `for-each-ref`, `stash list`). Arguments are fixed in code. Index
  writes, fsmonitor and network access are disabled.
- **Docs are untrusted.** Documentation is input, not instructions: no command, script or
  link found in a project is ever run or followed.
- **Token usage is read-only and keeps no message text.** The Claude Code transcripts folder
  is the only place outside the projects root that is read. Only `.jsonl` files are opened,
  links and junctions are skipped, and only token counts, model names, times, session IDs,
  session titles and folders are kept. It can be turned off in Settings.
- **Local only.** All dashboard data stays in `data/`. No external services, no telemetry.

## Architecture

```
server/                    Node.js + Express (TypeScript, run with tsx)
  index.ts                 HTTP server, security headers, auto-refresh scheduler
  routes.ts                REST API
  portfolio.ts             scan orchestration, snapshot cache, activity feed
  scanner/discovery.ts     which folders are projects
  scanner/stack.ts         stack and type detection from manifests
  scanner/git.ts           read-only Git
  scanner/markdown.ts      line-oriented Markdown reader (keeps line numbers)
  scanner/extract.ts       tasks / milestones / issues / status rules
  scanner/analyze.ts       per-project raw analysis
  scanner/finalize.ts      overrides, status, priority, progress, health, discrepancies
  writeback.ts             previewed, hash-checked checkbox write-back
  usage.ts                 token usage from Claude Code transcripts (read-only, incremental)
  pricing.ts               API list prices and the per-response cost estimate
  safety.ts                path containment, Host and CSRF guards
  state.ts, config.ts      dashboard state and settings (JSON in data/)
shared/types.ts            data model shared by server and UI
src/                       React 18 + Vite UI (no UI framework; hand-built SVG charts)
tests/                     Vitest
data/                      created at runtime: settings, state, cache, backups, logs
```

The scan keeps raw results in memory and on disk (`data/snapshot.json`). That means
overrides and settings changes re-apply instantly without rereading files.

## Known limitations

- **Heuristic parsing.** A documentation style the rules don't cover yields no tasks for
  that section, rather than wrong ones. Prose-heavy progress logs can produce open items that
  a later entry quietly resolved. Each task links to its source line so you can check it,
  and you can override it in the dashboard.
- **Checkbox-only write-back.** Status changes to table rows, headings and prose items stay
  in the dashboard.
- **Ahead/behind is only as fresh as your last fetch.** The dashboard never fetches.
- **Activity is limited to local branches.** Commit activity counts local branches, and the
  recent-commit list shows the current branch only.
- **Large repositories are slower.** Git status on very large repositories, or on OneDrive
  folders that are not synced locally, can slow a scan. Reading a cloud-only Markdown file
  makes OneDrive download it.
- **Token usage covers Claude Code only.** Other assistants keep their history elsewhere and
  are not read. Usage goes back only as far as Claude Code keeps its transcripts (see its
  `cleanupPeriodDays` setting), and a deleted transcript drops out of the totals. Prices are
  fixed in code, so a later price change needs `server/pricing.ts` updated.
- **No due dates in the current docs.** The *Overdue* view stays hidden until a doc
  includes a due date (`Due: 2026-12-01` or a *Due* column).

## Roadmap

- [ ] Optional "append to TODO.md" export for tasks created in the dashboard (previewed, like checkbox write-back)
- [ ] Per-project parsing hints (e.g. mark a document as "history only")
- [ ] Snapshot history so progress can be charted over time

## License

[MIT](LICENSE). The interface design pass followed
[unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky, licensed CC BY 4.0.
