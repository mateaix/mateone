export interface CooldownEntry {
  key: string;
  selection: string;
  untilMs: number;
  explicit: boolean;
  reason: string;
  updatedAtMs: number;
}

const STORAGE_KEY = 'mateone.selectionCooldowns.v1';
const DEFAULT_RATE_LIMIT_MS = 60_000;
const DEFAULT_QUOTA_EXHAUSTED_MS = 300_000;
const MAX_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MIN_COOLDOWN_MS = 5_000;

export function encodeCooldownKey(selection: string): string {
  const clean = selection.trim();
  return `v1:${encodeURIComponent(clean)}`;
}

export function decodeCooldownKey(rawKey: string): string | null {
  if (!rawKey) return null;
  if (rawKey.startsWith('v1:')) {
    try {
      return decodeURIComponent(rawKey.slice(3)) || null;
    } catch {
      return null;
    }
  }
  return rawKey;
}

export function parseCooldownDurationMs(
  errorMessage: string,
  nowMs = Date.now(),
): { durationMs: number; explicit: boolean } {
  const msg = errorMessage.trim();
  const lower = msg.toLowerCase();

  // 1. Explicit ISO timestamp like "resets at 2026-12-18T05:00:00Z" or "reset_at=..."
  const isoMatch = msg.match(
    /(?:resets?\s*(?:at|on)|retry\s*(?:at|after))[:=\s]+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/i,
  );
  if (isoMatch?.[1]) {
    const parsed = Date.parse(isoMatch[1]);
    if (Number.isFinite(parsed) && parsed > nowMs) {
      return {
        durationMs: Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, parsed - nowMs)),
        explicit: true,
      };
    }
  }

  // 2. Compound duration like "2h 15m", "3m 30s", "try again in 45s", "Retry-After: 120"
  const compoundMatch = lower.match(
    /(?:retry[\s_-]*after|try again in|resets?\s*in|wait|cooldown)[:=\s]+(?:(\d+)\s*h(?:ours?|rs?)?\s*)?(?:(\d+)\s*m(?:in(?:utes?|s)?)?\s*)?(?:(\d+)\s*s(?:ec(?:onds?|s)?)?)?/i,
  );
  if (compoundMatch && (compoundMatch[1] || compoundMatch[2] || compoundMatch[3])) {
    const hours = Number(compoundMatch[1] ?? 0);
    const mins = Number(compoundMatch[2] ?? 0);
    const secs = Number(compoundMatch[3] ?? 0);
    const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
    if (Number.isFinite(totalMs) && totalMs > 0) {
      return {
        durationMs: Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, totalMs)),
        explicit: true,
      };
    }
  }

  // 3. Bare "Retry-After: 45" header value
  const retryHeader = lower.match(/retry[\s_-]*after[:=\s]+(\d{1,6})\b/);
  if (retryHeader?.[1]) {
    const secs = Number(retryHeader[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return {
        durationMs: Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, secs * 1000)),
        explicit: true,
      };
    }
  }

  const isHardQuota =
    /quota[\s_-]?(exceeded|exhausted|reached)|credits?[\s_-]?(exhausted|insufficient|depleted)|\b1113\b/.test(
      lower,
    );
  return {
    durationMs: isHardQuota ? DEFAULT_QUOTA_EXHAUSTED_MS : DEFAULT_RATE_LIMIT_MS,
    explicit: false,
  };
}

function readCooldownStore(): Record<string, CooldownEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CooldownEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCooldownStore(map: Record<string, CooldownEntry>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mateone:cooldowns-changed'));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearExpiredCooldowns(nowMs = Date.now()): Record<string, CooldownEntry> {
  const store = readCooldownStore();
  const next: Record<string, CooldownEntry> = {};
  let changed = false;
  for (const [k, entry] of Object.entries(store)) {
    if (entry && typeof entry.untilMs === 'number' && entry.untilMs > nowMs) {
      next[k] = entry;
    } else {
      changed = true;
    }
  }
  if (changed) {
    writeCooldownStore(next);
  }
  return next;
}

export function recordSelectionCooldown(
  selection: string,
  errorMessage: string,
  nowMs = Date.now(),
): CooldownEntry | null {
  const clean = selection.trim();
  if (!clean) return null;
  const { durationMs, explicit } = parseCooldownDurationMs(errorMessage, nowMs);
  const untilMs = nowMs + durationMs;
  const key = encodeCooldownKey(clean);
  const store = clearExpiredCooldowns(nowMs);
  const existing = store[key];
  const mergedUntil = existing ? Math.max(existing.untilMs, untilMs) : untilMs;
  const entry: CooldownEntry = {
    key,
    selection: clean,
    untilMs: mergedUntil,
    explicit: explicit || Boolean(existing?.explicit),
    reason: errorMessage.trim().slice(0, 180),
    updatedAtMs: nowMs,
  };
  store[key] = entry;
  writeCooldownStore(store);
  return entry;
}

export function getActiveCooldown(
  selection?: string | null,
  nowMs = Date.now(),
): CooldownEntry | null {
  const clean = selection?.trim();
  if (!clean) return null;
  const store = readCooldownStore();
  const key = encodeCooldownKey(clean);
  const entry = store[key] ?? store[clean];
  if (!entry || entry.untilMs <= nowMs) return null;
  return entry;
}

export function listActiveCooldowns(nowMs = Date.now()): CooldownEntry[] {
  const store = readCooldownStore();
  return Object.values(store)
    .filter((entry) => entry && entry.untilMs > nowMs)
    .sort((a, b) => a.untilMs - b.untilMs);
}

export function clearSelectionCooldown(selection: string): void {
  const clean = selection.trim();
  if (!clean) return;
  const store = readCooldownStore();
  const key = encodeCooldownKey(clean);
  if (store[key] || store[clean]) {
    delete store[key];
    delete store[clean];
    writeCooldownStore(store);
  }
}

export function formatCooldownRemaining(remainingMs: number): string {
  const totalSecs = Math.max(1, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${secs}s`;
}

const SERVICE_BACKOFF_BASE_MS = 2_000;
const SERVICE_BACKOFF_MAX_MS = 60_000;
const serviceBackoffMap = new Map<string, { failures: number; retryAfterMs: number }>();
let onlineListenerBound = false;

function ensureOnlineResetListener(): void {
  if (onlineListenerBound || typeof window === 'undefined') return;
  onlineListenerBound = true;
  window.addEventListener('online', () => {
    clearServiceBackoff();
  });
}

export function recordServiceFailureBackoff(
  serviceKey: string,
  nowMs = Date.now(),
): { failures: number; delayMs: number; retryAfterMs: number } {
  ensureOnlineResetListener();
  const key = serviceKey.trim();
  const prev = serviceBackoffMap.get(key);
  const failures = (prev?.failures ?? 0) + 1;
  const delayMs = Math.min(
    SERVICE_BACKOFF_MAX_MS,
    SERVICE_BACKOFF_BASE_MS * Math.pow(2, Math.max(0, failures - 1)),
  );
  const retryAfterMs = nowMs + delayMs;
  if (key) {
    serviceBackoffMap.set(key, { failures, retryAfterMs });
  }
  return { failures, delayMs, retryAfterMs };
}

export function getServiceBackoffRemainingMs(
  serviceKey: string,
  nowMs = Date.now(),
): number {
  const key = serviceKey.trim();
  const entry = serviceBackoffMap.get(key);
  if (!entry) return 0;
  const rem = entry.retryAfterMs - nowMs;
  return rem > 0 ? rem : 0;
}

export function clearServiceBackoff(serviceKey?: string): void {
  if (!serviceKey) {
    serviceBackoffMap.clear();
    return;
  }
  serviceBackoffMap.delete(serviceKey.trim());
}
