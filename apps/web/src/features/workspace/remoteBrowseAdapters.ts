import { apiRequest } from '../../lib/api';
import {
  getConnectionConfig,
  isLoopbackUrl,
  normalizeEndpointUrl,
} from '../../lib/connection';
import type {
  DirectoryBrowserListing,
  DirectoryCreateResult,
  PathStatResult,
} from '../../lib/localRuntime';
import {
  createLocalDirectoryAdapter,
  type DirectoryBrowseAdapter,
} from './directoryBrowseAdapter';
import { basenameOfDir, normalizeExtraDirPath } from './extraDirsStore';

export type BrowseTargetKind = 'local' | 'server' | 'cloud' | 'device';

export interface BrowseTargetOption {
  id: string;
  label: string;
  kind: BrowseTargetKind;
  subtitle?: string;
  online: boolean;
  canBrowse: boolean;
  adapter: DirectoryBrowseAdapter;
}

export interface RemoteSavedProject {
  targetId: string;
  path: string;
  name: string;
  usedAt: number;
}

export const REMOTE_PROJECTS_STORAGE_KEY = 'mateone.workspace.remoteProjects.v1';
const MAX_REMOTE_PROJECTS_PER_TARGET = 12;

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function readAllRemoteProjects(): RemoteSavedProject[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(REMOTE_PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RemoteSavedProject =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RemoteSavedProject).targetId === 'string' &&
        typeof (item as RemoteSavedProject).path === 'string' &&
        (item as RemoteSavedProject).path.trim().length > 0,
    );
  } catch {
    return [];
  }
}

function writeAllRemoteProjects(items: RemoteSavedProject[]): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(REMOTE_PROJECTS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function getRemoteSavedProjects(targetId: string): RemoteSavedProject[] {
  return readAllRemoteProjects()
    .filter((item) => item.targetId === targetId)
    .sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0))
    .slice(0, MAX_REMOTE_PROJECTS_PER_TARGET);
}

export function addRemoteSavedProject(
  targetId: string,
  folderPath: string,
): RemoteSavedProject[] {
  const clean = folderPath.trim();
  if (!targetId || !clean || clean === '.') return getRemoteSavedProjects(targetId);
  const norm = normalizeExtraDirPath(clean);
  const all = readAllRemoteProjects();
  const others = all.filter((item) => item.targetId !== targetId);
  const existingForTarget = all.filter(
    (item) => item.targetId === targetId && normalizeExtraDirPath(item.path) !== norm,
  );
  const nextForTarget: RemoteSavedProject[] = [
    { targetId, path: clean, name: basenameOfDir(clean), usedAt: Date.now() },
    ...existingForTarget,
  ].slice(0, MAX_REMOTE_PROJECTS_PER_TARGET);
  writeAllRemoteProjects([...others, ...nextForTarget]);
  return nextForTarget;
}

export function removeRemoteSavedProject(
  targetId: string,
  folderPath: string,
): RemoteSavedProject[] {
  const norm = normalizeExtraDirPath(folderPath);
  const all = readAllRemoteProjects();
  const nextAll = all.filter(
    (item) => !(item.targetId === targetId && normalizeExtraDirPath(item.path) === norm),
  );
  writeAllRemoteProjects(nextAll);
  return nextAll.filter((item) => item.targetId === targetId);
}

async function fetchRemoteJson<T>(
  url: string,
  payload: Record<string, unknown>,
  timeoutMs = 5000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errBody = (await res.json()) as { error?: string; message?: string };
        msg = errBody.error || errBody.message || msg;
      } catch {
        // ignore non-json body
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function createRemoteEndpointAdapter(params: {
  id: string;
  label: string;
  endpointUrl: string;
}): DirectoryBrowseAdapter {
  const base = normalizeEndpointUrl(params.endpointUrl);
  return {
    id: params.id,
    label: params.label,
    kind: 'remote',
    listDir: (path, showHidden = false) =>
      fetchRemoteJson<DirectoryBrowserListing>(`${base}/v1/files/list-dirs`, {
        path: path?.trim() || null,
        show_hidden: showHidden,
      }),
    createDir: (parentPath, name) =>
      fetchRemoteJson<DirectoryCreateResult>(`${base}/v1/files/mkdir`, {
        parent_path: parentPath.trim(),
        name: name.trim(),
      }),
    statPath: (path) =>
      fetchRemoteJson<PathStatResult>(`${base}/v1/files/stat`, {
        path: path.trim(),
      }),
  };
}

export function createRelayOnlyDeviceAdapter(params: {
  id: string;
  label: string;
}): DirectoryBrowseAdapter {
  return {
    id: params.id,
    label: params.label,
    kind: 'remote',
    listDir: async () => {
      throw new Error(
        'Direct directory browsing is unavailable for relay-only devices. Enter a path manually or pick from Existing Projects.',
      );
    },
  };
}

interface RemoteDeviceApiRow {
  id: string;
  deviceName: string;
  platform: string;
  online: boolean;
  remoteControlEnabled: boolean;
}

interface CloudComputerApiRow {
  id: string;
  name: string;
  region: string;
  status: string;
  endpointUrl: string | null;
}

/**
 * Discovers available directory browsing targets: local machine, remote configured servers,
 * cloud computers with endpoints, and paired remote-control devices.
 */
export async function discoverBrowseTargets(): Promise<BrowseTargetOption[]> {
  const localTarget: BrowseTargetOption = {
    id: 'local',
    label: 'Local',
    kind: 'local',
    online: true,
    canBrowse: true,
    adapter: createLocalDirectoryAdapter(),
  };
  const targets: BrowseTargetOption[] = [localTarget];

  const cfg = getConnectionConfig();
  for (const srv of cfg.servers ?? []) {
    const cleanUrl = normalizeEndpointUrl(srv.url || '');
    if (!cleanUrl || isLoopbackUrl(cleanUrl)) continue;
    targets.push({
      id: `server:${srv.id}`,
      label: srv.name || cleanUrl,
      kind: 'server',
      subtitle: cleanUrl,
      online: true,
      canBrowse: true,
      adapter: createRemoteEndpointAdapter({
        id: `server:${srv.id}`,
        label: srv.name || cleanUrl,
        endpointUrl: cleanUrl,
      }),
    });
  }

  // Only query backend inventory if we are not in pure offline/local mode
  if (cfg.mode !== 'local') {
    const [devices, clouds] = await Promise.all([
      apiRequest<RemoteDeviceApiRow[]>('/api/v1/devices').catch(() => [] as RemoteDeviceApiRow[]),
      apiRequest<CloudComputerApiRow[]>('/api/v1/cloud-computers').catch(
        () => [] as CloudComputerApiRow[],
      ),
    ]);

    for (const c of Array.isArray(clouds) ? clouds : []) {
      const endpoint = c.endpointUrl ? normalizeEndpointUrl(c.endpointUrl) : '';
      const online = c.status === 'RUNNING' || c.status === 'ONLINE';
      const id = `cloud:${c.id}`;
      targets.push({
        id,
        label: c.name,
        kind: 'cloud',
        subtitle: c.region,
        online,
        canBrowse: Boolean(endpoint),
        adapter: endpoint
          ? createRemoteEndpointAdapter({ id, label: c.name, endpointUrl: endpoint })
          : createRelayOnlyDeviceAdapter({ id, label: c.name }),
      });
    }

    for (const d of Array.isArray(devices) ? devices : []) {
      if (!d.remoteControlEnabled) continue;
      const id = `device:${d.id}`;
      targets.push({
        id,
        label: d.deviceName,
        kind: 'device',
        subtitle: d.platform,
        online: Boolean(d.online),
        canBrowse: false,
        adapter: createRelayOnlyDeviceAdapter({ id, label: d.deviceName }),
      });
    }
  }

  return targets;
}
