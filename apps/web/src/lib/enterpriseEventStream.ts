import { getStoredToken, tryRefreshAccessToken } from './api';
import { getConnectionConfig, resolveBackendUrl } from './connection';
import { syncEnterpriseGovernanceIfNeeded } from './enterpriseSync';
import { shouldUseLocalWorkspaceStore } from './localWorkspaceStore';

export interface EnterpriseRealtimeEvent {
  id?: string;
  topic: string;
  payload: Record<string, unknown>;
  timestamp?: number;
}

export interface ParsedSseFrame {
  id?: string;
  event?: string;
  data?: string;
}

export const ENTERPRISE_EVENT_NAME = 'mateone:enterprise-event';

export function parseSseFrame(rawFrame: string): ParsedSseFrame | null {
  if (!rawFrame) return null;
  const lines = rawFrame.split(/\r?\n/);
  let id: string | undefined;
  let event: string | undefined;
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }
    if (field === 'id') {
      id = value;
    } else if (field === 'event') {
      event = value;
    } else if (field === 'data') {
      dataLines.push(value);
    }
  }

  if (id === undefined && event === undefined && dataLines.length === 0) {
    return null;
  }
  return {
    ...(id !== undefined ? { id } : {}),
    ...(event !== undefined ? { event } : {}),
    ...(dataLines.length > 0 ? { data: dataLines.join('\n') } : {}),
  };
}

function dispatchRealtimeEvent(frame: ParsedSseFrame): void {
  const topic = (frame.event || 'message').trim();
  if (!topic || topic === 'connected') {
    return;
  }

  let payload: Record<string, unknown> = {};
  let timestamp: number | undefined;
  if (frame.data) {
    try {
      const parsed = JSON.parse(frame.data) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.timestamp === 'number') {
          timestamp = parsed.timestamp;
        }
        if (typeof parsed.payloadJson === 'string') {
          try {
            const inner = JSON.parse(parsed.payloadJson) as unknown;
            payload = inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : { raw: parsed.payloadJson };
          } catch {
            payload = { raw: parsed.payloadJson };
          }
        } else {
          payload = parsed;
        }
      }
    } catch {
      payload = { raw: frame.data };
    }
  }

  const detail: EnterpriseRealtimeEvent = {
    ...(frame.id ? { id: frame.id } : {}),
    topic,
    payload,
    ...(timestamp !== undefined ? { timestamp } : {}),
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<EnterpriseRealtimeEvent>(ENTERPRISE_EVENT_NAME, { detail }));
  }

  if (topic === 'enterprise.governance.updated') {
    const tenantId = typeof payload.tenantId === 'string' ? payload.tenantId : undefined;
    void syncEnterpriseGovernanceIfNeeded(tenantId);
  }
}

export function startEnterpriseEventStream(): () => void {
  if (typeof window === 'undefined' || shouldUseLocalWorkspaceStore() || !getStoredToken()) {
    return () => {};
  }

  let stopped = false;
  let backoffMs = 1500;
  let retryTimer: number | null = null;
  let activeController: AbortController | null = null;

  const scheduleReconnect = () => {
    if (stopped) return;
    const wait = backoffMs;
    backoffMs = Math.min(30000, Math.round(backoffMs * 1.8));
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      void connect();
    }, wait);
  };

  const connect = async (): Promise<void> => {
    if (stopped || shouldUseLocalWorkspaceStore()) return;
    const token = getStoredToken();
    if (!token) return;

    const controller = new AbortController();
    activeController = controller;

    try {
      const response = await fetch(resolveBackendUrl('/api/v1/events/stream'), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
        signal: controller.signal,
      });

      if (response.status === 401) {
        const refreshed = await tryRefreshAccessToken();
        if (refreshed && !stopped) {
          backoffMs = 1500;
          void connect();
          return;
        }
        if (getConnectionConfig().mode === 'backend') {
          stopped = true;
        }
        return;
      }

      if (!response.ok || !response.body) {
        scheduleReconnect();
        return;
      }

      backoffMs = 1500;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split(/\r?\n\r?\n/);
        buffer = chunks.pop() ?? '';
        for (const raw of chunks) {
          const parsed = parseSseFrame(raw);
          if (parsed) {
            dispatchRealtimeEvent(parsed);
          }
        }
      }

      const trailing = buffer.trim();
      if (!stopped && trailing) {
        const parsed = parseSseFrame(trailing);
        if (parsed) {
          dispatchRealtimeEvent(parsed);
        }
      }
      scheduleReconnect();
    } catch {
      if (!stopped && !controller.signal.aborted) {
        scheduleReconnect();
      }
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  };

  void connect();

  return () => {
    stopped = true;
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };
}
