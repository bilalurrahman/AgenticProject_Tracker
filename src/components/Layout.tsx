import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity,
  CheckCircle2,
  FolderKanban,
  Gauge,
  HeartPulse,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Map,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  SquareKanban,
  Sun,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useStore } from '../lib/store';
import { relTime } from '../lib/format';
import { CommandPalette } from './CommandPalette';
import { TaskDrawer } from './TaskDrawer';
import { DocViewer } from './DocViewer';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/tasks', label: 'Tasks', icon: ListChecks },
  { to: '/kanban', label: 'Kanban', icon: SquareKanban },
  { to: '/roadmaps', label: 'Roadmaps', icon: Map },
  { to: '/health', label: 'Project health', icon: HeartPulse },
  { to: '/activity', label: 'Activity', icon: Activity },
  { to: '/usage', label: 'Token usage', icon: Gauge },
];

const TITLES: Record<string, string> = {
  '': 'Dashboard',
  projects: 'Projects',
  tasks: 'Tasks',
  kanban: 'Kanban',
  roadmaps: 'Roadmaps',
  health: 'Project health',
  activity: 'Activity',
  usage: 'Token usage',
  settings: 'Settings',
};

/** A ticked Markdown checkbox, drawn flat in the accent. */
function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="5" fill="var(--accent)" />
      <path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="var(--on-accent, #0f0f10)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Layout() {
  const { snapshot, projects, tasks, refresh, refreshing, meta, theme, setTheme, toasts, dismiss, error, loading } = useStore();
  const [palette, setPalette] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('tracker.sidebar') === 'collapsed';
    } catch {
      return false;
    }
  });
  const loc = useLocation();
  const section = loc.pathname.split('/')[1] ?? '';
  const projectId = section === 'projects' ? loc.pathname.split('/')[2] : undefined;
  const projectName = projectId ? projects.find((p) => p.id === decodeURIComponent(projectId))?.name ?? 'Project' : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.title = `${TITLES[section] ?? 'Project Tracker'} · Project Tracker`;
  }, [section]);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem('tracker.sidebar', c ? 'open' : 'collapsed');
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  const open = tasks.filter((t) => t.status !== 'done').length;
  const blocked = tasks.filter((t) => t.status === 'blocked').length;
  const attention = projects.filter((p) => p.health.status !== 'healthy').length;
  const counts: Record<string, number | undefined> = { '/projects': projects.length, '/tasks': open, '/kanban': blocked || undefined, '/health': attention || undefined };

  return (
    <div className={`app${collapsed ? ' collapsed' : ''}`}>
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <BrandMark />
          <div>
            Project Tracker
            <small>Local · read-only</small>
          </div>
        </div>
        <div className="nav-label">Portfolio</div>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} title={n.label}>
            <n.icon size={16} />
            <span>{n.label}</span>
            {counts[n.to] !== undefined && <span className="count">{counts[n.to]}</span>}
          </NavLink>
        ))}
        <div className="sidebar-foot">
          <NavLink to="/settings" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} title="Settings">
            <Settings size={16} />
            <span>Settings</span>
          </NavLink>
          <button className="nav-item" style={{ border: 'none', background: 'none', cursor: 'pointer', width: '100%' }} onClick={toggleCollapsed} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            <span>Collapse</span>
          </button>
        </div>
      </nav>

      <div className="main">
        <header className="topbar">
          <nav className="crumbs" aria-label="Location">
            {projectName ? (
              <>
                <NavLink to="/projects">Projects</NavLink>
                <span aria-hidden>/</span>
                <span className="here ellipsis">{projectName}</span>
              </>
            ) : (
              <span className="here">{TITLES[section] ?? 'Project Tracker'}</span>
            )}
          </nav>
          <div className="spacer" />
          <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Search projects and tasks">
            <Search size={16} />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="scan-state" title={meta?.nextScanAt ? `Next automatic scan ${new Date(meta.nextScanAt).toLocaleTimeString()}` : 'Automatic refresh is off'}>
            {refreshing ? (
              <>
                <Loader2 size={16} className="spin" /> Scanning
              </>
            ) : snapshot ? (
              <>
                <span className="live" aria-hidden /> Scanned {relTime(snapshot.generatedAt)}
              </>
            ) : null}
          </div>
          <button className="btn" onClick={() => refresh()} disabled={refreshing} title="Rescan every project (read-only)">
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
            <span className="hide-narrow">Refresh</span>
          </button>
          <button className="btn icon ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </header>
        <main className="content">
          {error && !snapshot ? (
            <div className="page">
              <div className="notice crit">
                <AlertTriangle size={16} />
                <div>
                  <b>Could not reach the Project Tracker API</b>. {error}. Start it with <code>npm start</code> (or <code>npm run dev</code>).
                </div>
              </div>
            </div>
          ) : loading && !snapshot ? (
            <div className="page">
              <div className="skeleton" style={{ height: 112 }} />
              <div className="grid g-3">
                <div className="skeleton" style={{ height: 260 }} />
                <div className="skeleton" style={{ height: 260 }} />
                <div className="skeleton" style={{ height: 260 }} />
              </div>
              <p className="muted small">Scanning your projects for the first time — this reads Markdown and Git state and can take a few seconds.</p>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <TaskDrawer />
      <DocViewer />
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast" role="status">
            {t.kind === 'error' ? <AlertTriangle size={16} color="var(--danger-ink)" /> : <CheckCircle2 size={16} color={t.kind === 'success' ? 'var(--accent-ink)' : 'var(--text-2)'} />}
            <span style={{ flex: 1 }}>{t.text}</span>
            <button className="btn ghost icon sm" onClick={() => dismiss(t.id)} aria-label="Dismiss">
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
