export type ExecutionMode = 'hybrid' | 'backend' | 'local';

export interface BackendServerProfile {
  id: string;
  name: string;
  url: string;
  builtIn?: boolean;
}

export interface ConnectionConfig {
  mode: ExecutionMode;
  backendUrl: string;
  servers: BackendServerProfile[];
  localBridgeUrl: string;
  localRuntimeUrl: string;
  localRelayUrl: string;
  localMcpUrl: string;
}

export const CONNECTION_STORAGE_KEY = 'mateone.connection.v1';
export const CONNECTION_CHANGED_EVENT = 'mateone:connection-changed';

export const DEFAULT_SERVER_PROFILES: BackendServerProfile[] = [
  {
    id: 'same-origin',
    name: 'Default Backend (Proxy / Same-Origin)',
    url: '',
    builtIn: true,
  },
  {
    id: 'local-java',
    name: 'Local Java Backend (:18080)',
    url: 'http://127.0.0.1:18080',
    builtIn: true,
  },
];

export interface RuntimeLocalPortsHint {
  bridgePort?: number;
  runtimePort?: number;
  relayPort?: number;
  mcpPort?: number;
}

export const DEFAULT_CONNECTION_CONFIG: ConnectionConfig = {
  mode: 'hybrid',
  backendUrl: '',
  servers: DEFAULT_SERVER_PROFILES,
  localBridgeUrl: 'http://127.0.0.1:8081',
  localRuntimeUrl: 'http://127.0.0.1:8082',
  localRelayUrl: 'http://127.0.0.1:8083',
  localMcpUrl: 'http://127.0.0.1:8084',
};

export function getDefaultConnectionConfig(): ConnectionConfig {
  const hint =
    typeof window !== 'undefined'
      ? (window as unknown as { __MATEONE_LOCAL_PORTS__?: RuntimeLocalPortsHint })
          .__MATEONE_LOCAL_PORTS__
      : undefined;
  const pickUrl = (port: number | undefined, fallback: string) =>
    typeof port === 'number' && Number.isFinite(port) && port > 0
      ? `http://127.0.0.1:${Math.floor(port)}`
      : fallback;

  return {
    ...DEFAULT_CONNECTION_CONFIG,
    servers: [...DEFAULT_SERVER_PROFILES],
    localBridgeUrl: pickUrl(hint?.bridgePort, DEFAULT_CONNECTION_CONFIG.localBridgeUrl),
    localRuntimeUrl: pickUrl(hint?.runtimePort, DEFAULT_CONNECTION_CONFIG.localRuntimeUrl),
    localRelayUrl: pickUrl(hint?.relayPort, DEFAULT_CONNECTION_CONFIG.localRelayUrl),
    localMcpUrl: pickUrl(hint?.mcpPort, DEFAULT_CONNECTION_CONFIG.localMcpUrl),
  };
}

export function normalizeEndpointUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

export function isLoopbackUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return trimmed.includes('127.0.0.1') || trimmed.includes('localhost');
  }
}

function resolveLocalServiceUrl(
  storedRaw: unknown,
  injectedDefault: string,
  stockDefault: string,
): string {
  const stored = normalizeEndpointUrl(String(storedRaw ?? ''));
  if (!stored) return injectedDefault;
  if (injectedDefault !== stockDefault && stored === stockDefault) {
    return injectedDefault;
  }
  return stored;
}

export function getConnectionConfig(): ConnectionConfig {
  const defaults = getDefaultConnectionConfig();
  try {
    const raw = localStorage.getItem(CONNECTION_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ConnectionConfig>;
    const mode: ExecutionMode =
      parsed.mode === 'hybrid' || parsed.mode === 'backend' || parsed.mode === 'local'
        ? parsed.mode
        : defaults.mode;
    const servers =
      Array.isArray(parsed.servers) && parsed.servers.length > 0
        ? parsed.servers.map((s) => ({
            id: String(s.id || `srv_${Math.random().toString(36).slice(2, 8)}`),
            name: String(s.name || s.url || 'Server'),
            url: normalizeEndpointUrl(String(s.url ?? '')),
            builtIn: Boolean(s.builtIn),
          }))
        : defaults.servers;

    return {
      mode,
      backendUrl: normalizeEndpointUrl(String(parsed.backendUrl ?? '')),
      servers,
      localBridgeUrl: resolveLocalServiceUrl(
        parsed.localBridgeUrl,
        defaults.localBridgeUrl,
        DEFAULT_CONNECTION_CONFIG.localBridgeUrl,
      ),
      localRuntimeUrl: resolveLocalServiceUrl(
        parsed.localRuntimeUrl,
        defaults.localRuntimeUrl,
        DEFAULT_CONNECTION_CONFIG.localRuntimeUrl,
      ),
      localRelayUrl: resolveLocalServiceUrl(
        parsed.localRelayUrl,
        defaults.localRelayUrl,
        DEFAULT_CONNECTION_CONFIG.localRelayUrl,
      ),
      localMcpUrl: resolveLocalServiceUrl(
        parsed.localMcpUrl,
        defaults.localMcpUrl,
        DEFAULT_CONNECTION_CONFIG.localMcpUrl,
      ),
    };
  } catch {
    return defaults;
  }
}

export function saveConnectionConfig(patch: Partial<ConnectionConfig>): ConnectionConfig {
  const current = getConnectionConfig();
  const next: ConnectionConfig = {
    ...current,
    ...patch,
    backendUrl: normalizeEndpointUrl(
      patch.backendUrl !== undefined ? patch.backendUrl : current.backendUrl,
    ),
    localBridgeUrl: normalizeEndpointUrl(
      patch.localBridgeUrl !== undefined ? patch.localBridgeUrl : current.localBridgeUrl,
    ),
    localRuntimeUrl: normalizeEndpointUrl(
      patch.localRuntimeUrl !== undefined ? patch.localRuntimeUrl : current.localRuntimeUrl,
    ),
    localRelayUrl: normalizeEndpointUrl(
      patch.localRelayUrl !== undefined ? patch.localRelayUrl : current.localRelayUrl,
    ),
    localMcpUrl: normalizeEndpointUrl(
      patch.localMcpUrl !== undefined ? patch.localMcpUrl : current.localMcpUrl,
    ),
    servers: patch.servers ?? current.servers,
  };
  try {
    localStorage.setItem(CONNECTION_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(CONNECTION_CHANGED_EVENT));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function resolveBackendUrl(path: string, explicitBaseUrl?: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base =
    explicitBaseUrl !== undefined
      ? normalizeEndpointUrl(explicitBaseUrl)
      : getConnectionConfig().backendUrl;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
