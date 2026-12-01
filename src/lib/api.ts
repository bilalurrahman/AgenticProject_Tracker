import type { MetaInfo, Settings, Snapshot, UsageReport, WritebackPreview } from '../../shared/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      // Required by the server's CSRF guard for every state-changing request.
      'x-tracker-client': '1',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

export interface SettingsPayload {
  settings: Settings;
  defaults: { thresholds: Settings['thresholds']; excludeDirs: string[]; docExcludeDirs: string[] };
  dataDir: string;
  logFile: string;
  sectionRules: { kind: string; label: string; examples: string }[];
  overrideCount: number;
  localTaskCount: number;
}

export const api = {
  meta: () => call<MetaInfo>('GET', '/api/meta'),
  snapshot: () => call<Snapshot>('GET', '/api/snapshot'),
  refresh: (projectId?: string) => call<Snapshot>('POST', '/api/refresh', projectId ? { projectId } : {}),
  usage: () => call<UsageReport>('GET', '/api/usage'),
  settings: () => call<SettingsPayload>('GET', '/api/settings'),
  saveSettings: (patch: Partial<Settings>) => call<{ settings: Settings; snapshot: Snapshot }>('PUT', '/api/settings', patch),
  projectOverride: (id: string, patch: Record<string, unknown>) => call<Snapshot>('PUT', `/api/projects/${encodeURIComponent(id)}/override`, patch),
  updateTask: (id: string, patch: Record<string, unknown>) => call<Snapshot>('PATCH', `/api/tasks/${encodeURIComponent(id)}`, patch),
  clearOverride: (id: string) => call<Snapshot>('DELETE', `/api/tasks/${encodeURIComponent(id)}/override`),
  clearAllOverrides: () => call<Snapshot>('POST', '/api/overrides/clear', {}),
  addTask: (task: Record<string, unknown>) => call<Snapshot>('POST', '/api/tasks', task),
  deleteLocalTask: (id: string) => call<Snapshot>('DELETE', `/api/local-tasks/${encodeURIComponent(id)}`),
  previewWriteback: (id: string) => call<WritebackPreview>('POST', `/api/tasks/${encodeURIComponent(id)}/writeback/preview`, {}),
  applyWriteback: (id: string, fileHash: string) => call<Snapshot>('POST', `/api/tasks/${encodeURIComponent(id)}/writeback/apply`, { fileHash }),
  doc: (projectId: string, path: string) =>
    call<{ path: string; text: string; modified: string }>('GET', `/api/projects/${encodeURIComponent(projectId)}/doc?path=${encodeURIComponent(path)}`),
};
