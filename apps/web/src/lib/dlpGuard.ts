import { getConnectionConfig } from './connection';

export type DlpAction = 'off' | 'audit_only' | 'redact' | 'route_local' | 'block';

export interface DlpConfig {
  enabled: boolean;
  action: DlpAction;
  reversibleRedaction: boolean;
  strictLocalOnly: boolean;
  exemptLocalUpstreams: boolean;
  detectApiKeys: boolean;
  detectPrivateKeys: boolean;
  detectCredentialsAndJwts: boolean;
  detectPrivateIps: boolean;
  detectPii: boolean;
  customTerms: string[];
}

export interface DlpFinding {
  category: string;
  label: string;
  previewMasked: string;
  count: number;
}

export interface DlpAuditEvent {
  id: string;
  timestampMs: number;
  endpoint: string;
  model: string;
  targetUpstream: string;
  actionTaken: string;
  findingsCount: number;
  categories: string[];
  restoredInResponse: boolean;
  localRerouted: boolean;
}

export interface DlpSummary {
  config: DlpConfig;
  totalScanned: number;
  totalHits: number;
  totalRedacted: number;
  totalLocalRerouted: number;
  totalBlocked: number;
  categoryCounts: Record<string, number>;
  recentEvents: DlpAuditEvent[];
}

export interface DlpScanRequest {
  text: string;
  targetUpstream?: string;
  record?: boolean;
}

export interface DlpScanResponse {
  hit: boolean;
  localExempt: boolean;
  wouldAction: string;
  findings: DlpFinding[];
  redactedText: string;
  replacementCount: number;
}

export const DEFAULT_DLP_CONFIG: DlpConfig = {
  enabled: true,
  action: 'redact',
  reversibleRedaction: true,
  strictLocalOnly: false,
  exemptLocalUpstreams: true,
  detectApiKeys: true,
  detectPrivateKeys: true,
  detectCredentialsAndJwts: true,
  detectPrivateIps: true,
  detectPii: true,
  customTerms: [],
};

const FALLBACK_STORAGE_KEY = 'mateone.dlp.fallback.v1';

function bridgeBaseUrl(): string {
  return (getConnectionConfig().localBridgeUrl || 'http://127.0.0.1:8081').replace(/\/+$/, '');
}

function readFallbackSummary(): DlpSummary {
  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as DlpSummary;
    }
  } catch {
    // ignore storage failures
  }
  return {
    config: { ...DEFAULT_DLP_CONFIG },
    totalScanned: 0,
    totalHits: 0,
    totalRedacted: 0,
    totalLocalRerouted: 0,
    totalBlocked: 0,
    categoryCounts: {},
    recentEvents: [],
  };
}

function writeFallbackSummary(summary: DlpSummary): void {
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(summary));
  } catch {
    // ignore storage failures
  }
}

async function fetchBridgeJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${bridgeBaseUrl()}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export const dlpGuardApi = {
  async getSummary(): Promise<{ summary: DlpSummary; fromBridge: boolean }> {
    try {
      const summary = await fetchBridgeJson<DlpSummary>('/v1/dlp/summary');
      writeFallbackSummary(summary);
      return { summary, fromBridge: true };
    } catch {
      return { summary: readFallbackSummary(), fromBridge: false };
    }
  },

  async updateConfig(config: DlpConfig): Promise<{ config: DlpConfig; fromBridge: boolean }> {
    try {
      const saved = await fetchBridgeJson<DlpConfig>('/v1/dlp/config', {
        method: 'PUT',
        body: JSON.stringify(config),
      });
      const fallback = readFallbackSummary();
      writeFallbackSummary({ ...fallback, config: saved });
      return { config: saved, fromBridge: true };
    } catch {
      const fallback = readFallbackSummary();
      writeFallbackSummary({ ...fallback, config });
      return { config, fromBridge: false };
    }
  },

  async scanText(req: DlpScanRequest): Promise<DlpScanResponse | null> {
    try {
      return await fetchBridgeJson<DlpScanResponse>('/v1/dlp/scan', {
        method: 'POST',
        body: JSON.stringify(req),
      });
    } catch {
      return null;
    }
  },

  async resetLedger(): Promise<{ summary: DlpSummary; fromBridge: boolean }> {
    try {
      const summary = await fetchBridgeJson<DlpSummary>('/v1/dlp/reset', {
        method: 'POST',
      });
      writeFallbackSummary(summary);
      return { summary, fromBridge: true };
    } catch {
      const fallback = readFallbackSummary();
      const empty: DlpSummary = {
        ...fallback,
        totalScanned: 0,
        totalHits: 0,
        totalRedacted: 0,
        totalLocalRerouted: 0,
        totalBlocked: 0,
        categoryCounts: {},
        recentEvents: [],
      };
      writeFallbackSummary(empty);
      return { summary: empty, fromBridge: false };
    }
  },
};
