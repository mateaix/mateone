import { getConnectionConfig, isTauriDesktop, resolveBackendUrl } from './connection';
import type { LocaleCode } from './api';
import { translate } from '../i18n/translate';
import {
  makeSessionView,
  maskKey,
  parseJsonBody,
  readBrowserFallback,
  runtimeStoreFetch,
  RUNTIME_TIMEOUT_MS,
  withRuntimeOrBrowserFallback,
  writeBrowserFallback,
  type LocalStoreStatsView,
  type StoredBotRecord,
  type StoredFavoriteRecord,
  type StoredGoalRecord,
  type StoredMemoryRecord,
  type StoredMessageRecord,
  type StoredProviderRecord,
  type StoredSessionRecord,
} from './localWorkspaceTypes';
import { handleLocalBotGroupApiRequest } from './localBotGroupStore';
import { handleLocalImApiRequest } from './localImStore';
import { handleLocalMarketplaceApiRequest } from './localMarketplaceStore';
import { handleLocalMemoryApiRequest } from './localMemoryStore';
import { handleLocalScheduleApiRequest } from './localScheduleStore';
import { parseBotMarkdownImport } from '../features/bots/companionTypes';

export type { LocalStoreStatsView };

const VALID_LOCALES: ReadonlyArray<LocaleCode> = ['en', 'zh-CN', 'ja', 'es', 'ko'];

function readStoredLocale(): LocaleCode {
  try {
    const raw = localStorage.getItem('mateone.locale') as LocaleCode | null;
    if (raw && VALID_LOCALES.includes(raw)) return raw;
  } catch {
    // ignore
  }
  return 'en';
}

function readStoredThemeMode(): string {
  try {
    const raw = localStorage.getItem('mateone.themeMode');
    if (raw === 'dark' || raw === 'light' || raw === 'system') return raw;
  } catch {
    // ignore
  }
  return 'dark';
}

function readStoredThemeId(): string {
  try {
    return localStorage.getItem('mateone.themeId') || 'mateone-dark';
  } catch {
    return 'mateone-dark';
  }
}

export function shouldUseLocalWorkspaceStore(): boolean {
  const cfg = getConnectionConfig();
  return cfg.mode === 'local' || (isTauriDesktop() && !cfg.backendUrl.trim());
}

interface RawBridgePreset {
  id: string;
  name: string;
  nameEn?: string;
  category?: string;
  wireProtocol?: string;
  protocol?: string;
  defaultBaseUrl?: string;
  docsUrl?: string | null;
  brandKind?: string;
  isLocal?: boolean;
  supportsSharing?: boolean;
  supportsFastMode?: boolean;
  supportsSubscription?: boolean;
  runtimes?: Record<string, string>;
  models?: Array<{
    id: string;
    displayName?: string;
    providerId?: string;
    vendor?: string;
    modality?: string;
    capabilities?: {
      vision?: boolean;
      toolUse?: boolean;
      thinking?: boolean;
      effortLevels?: string[];
      defaultEffort?: string | null;
      contextWindow?: number;
      maxOutputTokens?: number;
      inputCostPerMtok?: number;
      outputCostPerMtok?: number;
    };
  }>;
}

async function buildOfflineCatalog() {
  const cfg = getConnectionConfig();
  let rustBridgeHealthy = false;
  let builtinProviders: unknown[] = [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RUNTIME_TIMEOUT_MS);
    try {
      const res = await fetch(`${cfg.localBridgeUrl}/v1/catalog/providers`, {
        signal: controller.signal,
      });
      if (res.ok) {
        rustBridgeHealthy = true;
        const json = (await res.json()) as { providers?: RawBridgePreset[] };
        builtinProviders = (json.providers ?? []).map((p) => ({
          id: p.id,
          name: p.name,
          nameEn: p.nameEn,
          category: p.category,
          protocol: p.protocol || p.wireProtocol || 'openai-chat',
          defaultBaseUrl: p.defaultBaseUrl ?? '',
          docsUrl: p.docsUrl ?? null,
          brandKind: p.brandKind,
          isLocal: Boolean(p.isLocal),
          supportsSharing: p.supportsSharing ?? true,
          supportsFastMode: Boolean(p.supportsFastMode),
          supportsSubscription: Boolean(p.supportsSubscription),
          runtimes: p.runtimes ?? {},
          models: (p.models ?? []).map((m) => ({
            id: m.id,
            displayName: m.displayName ?? m.id,
            providerId: m.providerId ?? p.id,
            vendor: m.vendor,
            modality: m.modality ?? 'chat',
            vision: Boolean(m.capabilities?.vision),
            toolUse: Boolean(m.capabilities?.toolUse ?? true),
            thinking: Boolean(m.capabilities?.thinking),
            effortLevels: m.capabilities?.effortLevels ?? [],
            defaultEffort: m.capabilities?.defaultEffort ?? null,
            contextWindow: m.capabilities?.contextWindow ?? 128000,
            maxOutputTokens: m.capabilities?.maxOutputTokens ?? 16384,
            inputCostPerMtok: m.capabilities?.inputCostPerMtok ?? 0,
            outputCostPerMtok: m.capabilities?.outputCostPerMtok ?? 0,
          })),
        }));
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    rustBridgeHealthy = false;
  }

  const [customProviders, favorites] = await Promise.all([
    withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch<StoredProviderRecord[]>('/v1/local-store/providers'),
      () => readBrowserFallback().providers.map(({ apiKey: _ak, ...pub }) => pub),
    ),
    withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch<StoredFavoriteRecord[]>('/v1/local-store/favorites'),
      () => readBrowserFallback().favorites,
    ),
  ]);

  return {
    rustBridgeHealthy,
    builtinProviders,
    customProviders,
    sharedProviders: [],
    favorites,
  };
}

export async function getLocalCustomProviderRuntime(providerId: string): Promise<{
  baseUrl: string;
  protocolType: string;
  apiKey?: string;
} | null> {
  return withRuntimeOrBrowserFallback(
    () =>
      runtimeStoreFetch<{ baseUrl: string; protocolType: string; apiKey?: string | null }>(
        `/v1/local-store/providers/${encodeURIComponent(providerId)}/secret`,
      ).then((r) => ({
        baseUrl: r.baseUrl,
        protocolType: r.protocolType,
        apiKey: r.apiKey ?? undefined,
      })),
    () => {
      const db = readBrowserFallback();
      const hit = db.providers.find((p) => p.id === providerId);
      if (!hit) return null;
      return {
        baseUrl: hit.baseUrl,
        protocolType: hit.protocolType,
        apiKey: hit.apiKey ?? undefined,
      };
    },
  ).catch(() => null);
}

export async function getLocalStoreStats(): Promise<LocalStoreStatsView | null> {
  try {
    return await runtimeStoreFetch<LocalStoreStatsView>('/v1/local-store/health');
  } catch {
    return null;
  }
}

export async function syncLocalWorkspaceToBackend(): Promise<{
  syncedSessions: number;
  skippedSessions: number;
}> {
  const cfg = getConnectionConfig();
  const token = (() => {
    try {
      return localStorage.getItem('mateone.accessToken');
    } catch {
      return null;
    }
  })();

  const all = await runtimeStoreFetch<
    Array<{ session: StoredSessionRecord }>
  >('/v1/local-store/sessions?includeArena=false');
  const unsynced = all
    .map((item) => item.session)
    .filter((s) => !s.syncedRemoteId && s.source !== 'arena');

  let syncedSessions = 0;
  let skippedSessions = 0;

  for (const s of unsynced) {
    try {
      const detail = await runtimeStoreFetch<{
        messages: StoredMessageRecord[];
      }>(`/v1/local-store/sessions/${encodeURIComponent(s.id)}`);

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const createRes = await fetch(resolveBackendUrl('/api/v1/sessions', cfg.backendUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: s.title,
          harnessKind: s.harnessKind,
          workingDir: s.workingDir || '.',
          providerId: s.providerId || undefined,
          modelId: s.modelId || undefined,
          imInboxBound: false,
        }),
      });
      if (!createRes.ok) {
        skippedSessions += 1;
        continue;
      }
      const createEnv = (await createRes.json()) as {
        success?: boolean;
        data?: { session?: { id?: string } };
      };
      const remoteId = createEnv.data?.session?.id;
      if (!createEnv.success || !remoteId) {
        skippedSessions += 1;
        continue;
      }

      for (const m of detail.messages ?? []) {
        await fetch(resolveBackendUrl(`/api/v1/sessions/${remoteId}/messages`, cfg.backendUrl), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            role: m.role,
            harnessKind: m.harnessKind || s.harnessKind,
            senderName: m.senderName || (m.role === 'user' ? 'User' : 'Assistant'),
            contentText: m.contentText,
            toolCallsJson: m.toolCallsJson || undefined,
            usageJson: m.usageJson || undefined,
          }),
        });
      }

      await runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(s.id)}/sync-mark`, {
        method: 'POST',
        body: JSON.stringify({ remoteId }),
      });
      syncedSessions += 1;
    } catch {
      skippedSessions += 1;
    }
  }

  return { syncedSessions, skippedSessions };
}

export async function handleLocalOfflineApiRequest<T>(
  rawPath: string,
  options: RequestInit = {},
): Promise<T> {
  return (await dispatchLocalOfflineApiRequest(rawPath, options)) as T;
}

async function dispatchLocalOfflineApiRequest(
  rawPath: string,
  options: RequestInit = {},
): Promise<unknown> {
  const url = new URL(rawPath, 'http://localhost');
  const path = url.pathname;
  const method = (options.method ?? 'GET').toUpperCase();
  const body = parseJsonBody(options);

  if (path === '/api/v1/auth/me' && method === 'GET') {
    return {
      id: 'local-offline',
      username: 'local',
      email: null,
      displayName: 'Local Mode (Offline)',
      region: 'local',
      locale: readStoredLocale(),
      themeMode: readStoredThemeMode(),
      themeId: readStoredThemeId(),
      skipLoginLocal: true,
      role: 'USER',
      devices: [
        {
          id: 'local-device',
          deviceName: 'Local Workstation',
          platform: 'desktop',
          appVersion: '0.3.4-SNAPSHOT',
          online: true,
        },
      ],
    };
  }

  // ---- Sessions & Inbox ----
  if (path === '/api/v1/sessions/inbox' && method === 'GET') {
    return await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/sessions/inbox'),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const items = db.sessions
          .filter((s) => s.source !== 'arena')
          .map((s) => makeSessionView(s, (db.messages[s.id] ?? []).length, now));
        return {
          inbox: items.filter((i) => i.inboxSection === 'inbox'),
          working: items.filter((i) => i.inboxSection === 'working'),
          snoozed: items.filter((i) => i.inboxSection === 'snoozed'),
          archived: items.filter((i) => i.inboxSection === 'archived'),
        };
      },
    );
  }

  if (path === '/api/v1/sessions' && method === 'GET') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/sessions'),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        return db.sessions
          .filter((s) => s.source !== 'arena')
          .map((s) => makeSessionView(s, (db.messages[s.id] ?? []).length, now));
      },
    )) as unknown;
  }

  if (path === '/api/v1/sessions' && method === 'POST') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/sessions', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const session: StoredSessionRecord = {
          id: `loc_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
          accountId: 'local-offline',
          title: String(body.title || 'New Conversation'),
          harnessKind: String(body.harnessKind || 'claude-code'),
          providerId: (body.providerId as string | undefined) || null,
          modelId: (body.modelId as string | undefined) || null,
          workingDir: String(body.workingDir || '.'),
          status: 'active',
          snoozedUntil: null,
          archivedAt: null,
          lastUserMessageAt: null,
          lastAssistantMessageAt: null,
          createdAt: now,
          updatedAt: now,
          source: String(body.source || 'desktop-local'),
          imInboxBound: Boolean(body.imInboxBound),
        };
        db.sessions.unshift(session);
        db.messages[session.id] = [];
        writeBrowserFallback(db);
        return makeSessionView(session, 0, now);
      },
    )) as unknown;
  }

  const sessionShareMatch = path.match(/^\/api\/v1\/sessions\/([^/]+)\/shares$/);
  if (sessionShareMatch) {
    throw new Error(translate(readStoredLocale(), 'localStore.shareNeedsRemote'));
  }

  const sessionMsgMatch = path.match(/^\/api\/v1\/sessions\/([^/]+)\/messages$/);
  if (sessionMsgMatch) {
    const sid = decodeURIComponent(sessionMsgMatch[1]);
    if (method === 'POST') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}/messages`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const s = db.sessions.find((item) => item.id === sid);
          if (!s) throw new Error(translate(readStoredLocale(), 'localStore.sessionNotFound'));
          const list = db.messages[sid] ?? [];
          const seq = list.length > 0 ? list[list.length - 1].seq + 1 : 1;
          const msg: StoredMessageRecord = {
            id: `lmsg_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
            sessionId: sid,
            seq,
            role: String(body.role || 'user'),
            harnessKind: (body.harnessKind as string | undefined) || null,
            senderName: (body.senderName as string | undefined) || null,
            contentText: String(body.contentText ?? ''),
            toolCallsJson: (body.toolCallsJson as string | undefined) || null,
            usageJson: (body.usageJson as string | undefined) || null,
            createdAt: now,
          };
          list.push(msg);
          db.messages[sid] = list;
          if (msg.role === 'user') {
            s.lastUserMessageAt = now;
            s.snoozedUntil = null;
          } else if (msg.role === 'assistant') {
            s.lastAssistantMessageAt = now;
          }
          s.updatedAt = now;
          writeBrowserFallback(db);
          return msg;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      const fromSeq = Number(url.searchParams.get('fromSeq') ?? '1') || 1;
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(
            `/v1/local-store/sessions/${encodeURIComponent(sid)}/messages?fromSeq=${fromSeq}`,
            { method: 'DELETE' },
          ),
        () => {
          const db = readBrowserFallback();
          db.messages[sid] = (db.messages[sid] ?? []).filter((m) => m.seq < fromSeq);
          writeBrowserFallback(db);
          return { removed: true };
        },
      )) as unknown;
    }
  }

  const sessionActionMatch = path.match(
    /^\/api\/v1\/sessions\/([^/]+)\/(handoff|snooze|archive|unarchive|complete|inbox-handled)$/,
  );
  if (sessionActionMatch && method === 'POST') {
    const sid = decodeURIComponent(sessionActionMatch[1]);
    const rawAction = sessionActionMatch[2];
    const resolvedAction =
      rawAction === 'inbox-handled'
        ? 'complete'
        : rawAction === 'archive' && body.archived === false
          ? 'unarchive'
          : rawAction;

    const normalizedBody: Record<string, unknown> = { ...body };
    if (resolvedAction === 'snooze') {
      const rawUntil = body.snoozedUntil ?? body.snoozeUntil;
      let numericUntil: number | undefined;
      if (typeof rawUntil === 'number' && Number.isFinite(rawUntil)) {
        numericUntil = rawUntil;
      } else if (typeof rawUntil === 'string' && rawUntil.trim()) {
        const parsed = Date.parse(rawUntil);
        if (Number.isFinite(parsed)) numericUntil = parsed;
      }
      const mins =
        typeof body.minutes === 'number' && Number.isFinite(body.minutes)
          ? body.minutes
          : 120;
      delete normalizedBody.snoozedUntil;
      normalizedBody.snoozeUntil = numericUntil ?? Date.now() + mins * 60_000;
      normalizedBody.minutes = mins;
    }

    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}/${resolvedAction}`, {
          method: 'POST',
          body: JSON.stringify(normalizedBody),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const s = db.sessions.find((item) => item.id === sid);
        if (!s) throw new Error(translate(readStoredLocale(), 'localStore.sessionNotFound'));
        if (resolvedAction === 'handoff') {
          s.harnessKind = String(body.targetHarness || s.harnessKind);
        } else if (resolvedAction === 'snooze') {
          const mins = Number(normalizedBody.minutes ?? 120);
          s.snoozedUntil = Number(normalizedBody.snoozeUntil ?? now + mins * 60_000);
        } else if (resolvedAction === 'archive' || resolvedAction === 'complete') {
          s.status = 'archived';
          s.archivedAt = now;
          s.snoozedUntil = null;
        } else if (resolvedAction === 'unarchive') {
          s.status = 'active';
          s.archivedAt = null;
          s.snoozedUntil = null;
        }
        s.updatedAt = now;
        writeBrowserFallback(db);
        return makeSessionView(s, (db.messages[sid] ?? []).length, now);
      },
    )) as unknown;
  }

  if (path === '/api/v1/sessions/search' && method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') ?? '20') || 20));
    if (!q) return [];
    return (await withRuntimeOrBrowserFallback<unknown>(
      async () => {
        const sessions = (await runtimeStoreFetch('/v1/local-store/sessions')) as Array<{
          session: StoredSessionRecord;
        }>;
        const details = await Promise.all(
          sessions.slice(0, 30).map((sv) =>
            runtimeStoreFetch<{ session: { session: StoredSessionRecord }; messages: StoredMessageRecord[] }>(
              `/v1/local-store/sessions/${encodeURIComponent(sv.session.id)}`,
            ).catch(() => null),
          ),
        );
        const hits: StoredMessageRecord[] = [];
        for (const d of details) {
          if (!d) continue;
          const sid = d.session.session.id;
          let matchedMsg = false;
          for (const msg of d.messages) {
            if ((msg.contentText ?? '').toLowerCase().includes(q)) {
              hits.push(msg);
              matchedMsg = true;
              if (hits.length >= limit) return hits;
            }
          }
          if (!matchedMsg && d.session.session.title.toLowerCase().includes(q)) {
            hits.push({
              id: `title_${sid}`,
              sessionId: sid,
              seq: 0,
              role: 'session',
              harnessKind: d.session.session.harnessKind,
              senderName: null,
              contentText: d.session.session.title,
              usageJson: null,
              createdAt: d.session.session.updatedAt,
            });
            if (hits.length >= limit) return hits;
          }
        }
        return hits;
      },
      () => {
        const db = readBrowserFallback();
        const hits: StoredMessageRecord[] = [];
        for (const s of db.sessions) {
          const msgs = db.messages[s.id] ?? [];
          let matchedMsg = false;
          for (const msg of msgs) {
            if ((msg.contentText ?? '').toLowerCase().includes(q)) {
              hits.push(msg);
              matchedMsg = true;
              if (hits.length >= limit) return hits;
            }
          }
          if (!matchedMsg && s.title.toLowerCase().includes(q)) {
            hits.push({
              id: `title_${s.id}`,
              sessionId: s.id,
              seq: 0,
              role: 'session',
              harnessKind: s.harnessKind,
              senderName: null,
              contentText: s.title,
              usageJson: null,
              createdAt: s.updatedAt,
            });
            if (hits.length >= limit) return hits;
          }
        }
        return hits;
      },
    )) as unknown;
  }

  const sessionTagsMatch = path.match(/^\/api\/v1\/sessions\/([^/]+)\/tags$/);
  if (sessionTagsMatch && method === 'GET') {
    return [];
  }

  const sessionIdMatch = path.match(/^\/api\/v1\/sessions\/([^/]+)$/);
  if (sessionIdMatch) {
    const sid = decodeURIComponent(sessionIdMatch[1]);
    if (method === 'GET') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () => runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}`),
        () => {
          const db = readBrowserFallback();
          const s = db.sessions.find((item) => item.id === sid);
          if (!s) throw new Error(translate(readStoredLocale(), 'localStore.sessionNotFound'));
          const msgs = db.messages[sid] ?? [];
          return { session: makeSessionView(s, msgs.length), messages: msgs };
        },
      )) as unknown;
    }
    if (method === 'PATCH') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const s = db.sessions.find((item) => item.id === sid);
          if (!s) throw new Error(translate(readStoredLocale(), 'localStore.sessionNotFound'));
          if (typeof body.title === 'string' && body.title.trim()) s.title = body.title.trim();
          if (typeof body.status === 'string') s.status = body.status;
          s.updatedAt = now;
          writeBrowserFallback(db);
          return makeSessionView(s, (db.messages[sid] ?? []).length, now);
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.sessions = db.sessions.filter((item) => item.id !== sid);
          delete db.messages[sid];
          writeBrowserFallback(db);
          return { deleted: true };
        },
      )) as unknown;
    }
  }

  // ---- Bots / Companions ----
  if (path === '/api/v1/bots' && method === 'GET') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/bots'),
      () => readBrowserFallback().bots,
    )) as unknown;
  }

  if ((path === '/api/v1/bots' || path === '/api/v1/bots/import') && method === 'POST') {
    const payload: Record<string, unknown> =
      path === '/api/v1/bots/import'
        ? parseBotMarkdownImport(String(body.markdown ?? ''))
        : body;
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/bots', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const instructions =
          (payload.systemInstructions as string | undefined) ||
          (payload.systemPrompt as string | undefined) ||
          null;
        const bot: StoredBotRecord = {
          id: `lbot_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
          name: String(payload.name || 'Companion'),
          avatarJson: String(payload.avatarJson || '{}'),
          rolePrompt: (payload.rolePrompt as string | undefined) || null,
          systemPrompt: instructions,
          systemInstructions: instructions,
          defaultHarness: String(payload.defaultHarness || 'claude-code'),
          defaultModel: (payload.defaultModel as string | undefined) || null,
          skillsJson: String(payload.skillsJson || '[]'),
          toolsJson: String(payload.toolsJson || '{}'),
          avatarEmoji: (payload.avatarEmoji as string | undefined) || null,
          version: 1,
          isCloud: Boolean(payload.isCloud),
          createdAt: now,
          updatedAt: now,
        };
        db.bots.unshift(bot);
        writeBrowserFallback(db);
        return bot;
      },
    )) as unknown;
  }

  const botIdMatch = path.match(/^\/api\/v1\/bots\/([^/]+)$/);
  if (botIdMatch) {
    const bid = decodeURIComponent(botIdMatch[1]);
    if (method === 'PUT') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/bots/${encodeURIComponent(bid)}`, {
            method: 'PUT',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const bot = db.bots.find((b) => b.id === bid);
          if (!bot) throw new Error(translate(readStoredLocale(), 'localStore.companionNotFound'));
          const normOpt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
          if (typeof body.name === 'string' && body.name.trim()) bot.name = body.name.trim();
          if (typeof body.avatarJson === 'string') bot.avatarJson = body.avatarJson;
          if ('rolePrompt' in body) bot.rolePrompt = normOpt(body.rolePrompt);
          if ('systemInstructions' in body || 'systemPrompt' in body) {
            const nextInst = normOpt(body.systemInstructions ?? body.systemPrompt);
            bot.systemInstructions = nextInst;
            bot.systemPrompt = nextInst;
          }
          bot.defaultHarness = String(body.defaultHarness || bot.defaultHarness);
          if ('defaultModel' in body) bot.defaultModel = normOpt(body.defaultModel);
          if (typeof body.skillsJson === 'string') bot.skillsJson = body.skillsJson;
          if (typeof body.toolsJson === 'string') bot.toolsJson = body.toolsJson;
          if ('avatarEmoji' in body) {
            bot.avatarEmoji = normOpt(body.avatarEmoji);
          }
          bot.version += 1;
          bot.updatedAt = now;
          writeBrowserFallback(db);
          return bot;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/bots/${encodeURIComponent(bid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.bots = db.bots.filter((b) => b.id !== bid);
          writeBrowserFallback(db);
          return undefined;
        },
      )) as unknown;
    }
  }

  const rawQuery = url.search.replace(/^\?/, '');
  const botGroupRes = await handleLocalBotGroupApiRequest(path, method, body, rawQuery);
  if (botGroupRes.handled) {
    return botGroupRes.data;
  }

  // ---- Model Catalog, Custom BYOK Providers & Favorites ----
  if (path === '/api/v1/models/catalog' && method === 'GET') {
    return await buildOfflineCatalog();
  }

  if (path === '/api/v1/models/providers' && method === 'POST') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/providers', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const rawKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
        const prov: StoredProviderRecord = {
          id: `lprov_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
          name: String(body.name || 'Custom Provider'),
          protocolType: String(body.protocolType || 'openai-chat'),
          baseUrl: String(body.baseUrl || '').trim().replace(/\/+$/, ''),
          apiKey: rawKey || null,
          apiKeyMasked: maskKey(rawKey),
          modelsJson: String(body.modelsJson || '[]'),
          shareEnabled: Boolean(body.shareEnabled),
          enabled: body.enabled !== false,
          ownedByCaller: true,
          createdAt: now,
          updatedAt: now,
        };
        db.providers.push(prov);
        writeBrowserFallback(db);
        const { apiKey: _ak, ...pub } = prov;
        return pub;
      },
    )) as unknown;
  }

  const provIdMatch = path.match(/^\/api\/v1\/models\/providers\/([^/]+)(\/share)?$/);
  if (provIdMatch) {
    const pid = decodeURIComponent(provIdMatch[1]);
    if (provIdMatch[2] === '/share' && method === 'PUT') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/providers/${encodeURIComponent(pid)}`, {
            method: 'PUT',
            body: JSON.stringify({ name: '', baseUrl: '', shareEnabled: Boolean(body.shareEnabled) }),
          }),
        () => ({ ok: true }),
      )) as unknown;
    }
    if (method === 'PUT') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/providers/${encodeURIComponent(pid)}`, {
            method: 'PUT',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const prov = db.providers.find((p) => p.id === pid);
          if (!prov) throw new Error(translate(readStoredLocale(), 'localStore.providerNotFound'));
          if (typeof body.name === 'string' && body.name.trim()) prov.name = body.name.trim();
          if (typeof body.protocolType === 'string') prov.protocolType = body.protocolType;
          if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
            prov.baseUrl = body.baseUrl.trim().replace(/\/+$/, '');
          }
          if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
            prov.apiKey = body.apiKey.trim();
            prov.apiKeyMasked = maskKey(prov.apiKey);
          }
          if (typeof body.modelsJson === 'string') prov.modelsJson = body.modelsJson;
          if (typeof body.enabled === 'boolean') prov.enabled = body.enabled;
          prov.updatedAt = Date.now();
          writeBrowserFallback(db);
          const { apiKey: _ak, ...pub } = prov;
          return pub;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/providers/${encodeURIComponent(pid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.providers = db.providers.filter((p) => p.id !== pid);
          writeBrowserFallback(db);
          return { deleted: true };
        },
      )) as unknown;
    }
  }

  if (path === '/api/v1/models/favorites') {
    if (method === 'POST') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch('/v1/local-store/favorites', {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const fav: StoredFavoriteRecord = {
            id: `lfav_${Math.random().toString(36).slice(2, 10)}`,
            providerId: String(body.providerId || ''),
            modelId: String(body.modelId || ''),
            createdAt: Date.now(),
          };
          db.favorites.push(fav);
          writeBrowserFallback(db);
          return fav;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      const providerId = url.searchParams.get('providerId') || '';
      const modelId = url.searchParams.get('modelId') || '';
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(
            `/v1/local-store/favorites?providerId=${encodeURIComponent(providerId)}&modelId=${encodeURIComponent(modelId)}`,
            { method: 'DELETE' },
          ),
        () => {
          const db = readBrowserFallback();
          db.favorites = db.favorites.filter(
            (f) => !(f.providerId === providerId && f.modelId === modelId),
          );
          writeBrowserFallback(db);
          return { removed: true };
        },
      )) as unknown;
    }
  }

  // ---- Offline Stubs & Graceful Cloud-Optional Endpoints ----
  if (path === '/api/v1/models/subscriptions') return [];
  if (path === '/api/v1/models/usage/summary') {
    return {
      totalRequests: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCacheReadTokens: 0,
      totalCacheWriteTokens: 0,
      totalCostUsdMicros: 0,
    };
  }
  if (path === '/api/v1/billing/wallet') {
    return {
      accountId: 'local-offline',
      planTier: 'local',
      balanceUsdMicros: 0,
      monthlyGrantUsdMicros: 0,
      totalSpentUsdMicros: 0,
      totalRechargedUsdMicros: 0,
      updatedAt: Date.now(),
    };
  }
  if (path === '/api/v1/billing/ledger' || path === '/api/v1/billing/managed-models') {
    return [];
  }
  if (
    method === 'GET' &&
    (path === '/api/v1/devices' ||
      path === '/api/v1/ssh-hosts' ||
      path === '/api/v1/cloud-computers')
  ) {
    return [];
  }
  // ---- Plugins, Skills & MCP (Local-First Marketplace Store) ----
  if (
    path.startsWith('/api/v1/marketplace/') ||
    path === '/api/v1/plugins' ||
    path.startsWith('/api/v1/plugins/') ||
    path === '/api/v1/skills' ||
    path.startsWith('/api/v1/skills/') ||
    path.startsWith('/api/v1/mcp/') ||
    path.startsWith('/api/v1/ghost-cards')
  ) {
    const mp = await handleLocalMarketplaceApiRequest(path, method, body, url.search);
    if (mp.handled) return mp.data;
  }

  // ---- Memory (SQLite-backed local-first store) ----
  if (path === '/api/v1/memory' || path.startsWith('/api/v1/memory/')) {
    return handleLocalMemoryApiRequest(path, method, body, url.search);
  }

  // ---- Goals ----
  if (path === '/api/v1/goals' && method === 'GET') {
    const sid = url.searchParams.get('sessionId')?.trim() || '';
    const runtimePath = sid
      ? `/v1/local-store/goals?sessionId=${encodeURIComponent(sid)}`
      : '/v1/local-store/goals';
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch(runtimePath),
      () => {
        const list = readBrowserFallback().goals;
        return sid ? list.filter((g) => g.sessionId === sid) : list;
      },
    )) as unknown;
  }
  if (path === '/api/v1/goals' && method === 'POST') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/goals', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const objective = String(body.objective || body.title || 'Goal').trim();
        const title = String(body.title || objective.slice(0, 60)).trim();
        const sessionId =
          typeof body.sessionId === 'string' && body.sessionId.trim()
            ? body.sessionId.trim()
            : null;
        if (sessionId) {
          db.goals = db.goals.filter((g) => g.sessionId !== sessionId);
        }
        const g: StoredGoalRecord = {
          id: `lgoal_${Math.random().toString(36).slice(2, 10)}`,
          sessionId,
          title,
          objective,
          description: (body.description as string | undefined) || null,
          acceptanceCriteria: (body.acceptanceCriteria as string | undefined) || null,
          status: String(body.status || 'active'),
          progressPct: Number(body.progressPct ?? 0),
          maxTurns: typeof body.maxTurns === 'number' && body.maxTurns > 0 ? Math.floor(body.maxTurns) : null,
          budgetTokens:
            typeof body.budgetTokens === 'number' && body.budgetTokens > 0
              ? Math.floor(body.budgetTokens)
              : null,
          noProgressLimit:
            body.noProgressLimit === null
              ? null
              : typeof body.noProgressLimit === 'number' && body.noProgressLimit > 0
                ? Math.floor(body.noProgressLimit)
                : 3,
          turnsUsed: 0,
          tokensUsed: 0,
          noProgressStreak: 0,
          lastReason: null,
          waitingSince: null,
          usageResetAt: null,
          networkFirstFailedAt: null,
          networkOnlineAttempts: 0,
          checkIntervalMs: typeof body.checkIntervalMs === 'number' ? body.checkIntervalMs : null,
          startedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        db.goals.unshift(g);
        writeBrowserFallback(db);
        return g;
      },
    )) as unknown;
  }
  const goalIdMatch = path.match(/^\/api\/v1\/goals\/([^/]+)$/);
  if (goalIdMatch && method === 'PATCH') {
    const gid = decodeURIComponent(goalIdMatch[1]);
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch(`/v1/local-store/goals/${encodeURIComponent(gid)}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const idx = db.goals.findIndex((g) => g.id === gid);
        if (idx < 0) throw new Error('Goal not found');
        const cur = db.goals[idx];
        const nextObj = typeof body.objective === 'string' && body.objective.trim()
          ? body.objective.trim()
          : cur.objective;
        const updated: StoredGoalRecord = {
          ...cur,
          ...(nextObj !== undefined ? { objective: nextObj } : {}),
          ...(typeof body.title === 'string' && body.title.trim()
            ? { title: body.title.trim() }
            : typeof body.objective === 'string' && body.objective.trim()
              ? { title: body.objective.trim().slice(0, 60) }
              : {}),
          ...(typeof body.status === 'string' && body.status.trim()
            ? { status: body.status.trim() }
            : {}),
          ...(typeof body.progressPct === 'number'
            ? { progressPct: Math.max(0, Math.min(100, body.progressPct)) }
            : {}),
          ...('maxTurns' in body ? { maxTurns: (body.maxTurns as number | null) ?? null } : {}),
          ...('budgetTokens' in body ? { budgetTokens: (body.budgetTokens as number | null) ?? null } : {}),
          ...('noProgressLimit' in body ? { noProgressLimit: (body.noProgressLimit as number | null) ?? null } : {}),
          ...(typeof body.turnsUsed === 'number' ? { turnsUsed: body.turnsUsed } : {}),
          ...(typeof body.tokensUsed === 'number' ? { tokensUsed: body.tokensUsed } : {}),
          ...(typeof body.noProgressStreak === 'number' ? { noProgressStreak: body.noProgressStreak } : {}),
          ...('lastReason' in body ? { lastReason: (body.lastReason as string | null) ?? null } : {}),
          ...('waitingSince' in body ? { waitingSince: (body.waitingSince as number | null) ?? null } : {}),
          ...('usageResetAt' in body ? { usageResetAt: (body.usageResetAt as number | null) ?? null } : {}),
          ...('networkFirstFailedAt' in body
            ? { networkFirstFailedAt: (body.networkFirstFailedAt as number | null) ?? null }
            : {}),
          ...(typeof body.networkOnlineAttempts === 'number'
            ? { networkOnlineAttempts: body.networkOnlineAttempts }
            : {}),
          updatedAt: Date.now(),
        };
        db.goals[idx] = updated;
        writeBrowserFallback(db);
        return updated;
      },
    )) as unknown;
  }
  if (goalIdMatch && method === 'DELETE') {
    const gid = decodeURIComponent(goalIdMatch[1]);
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch(`/v1/local-store/goals/${encodeURIComponent(gid)}`, { method: 'DELETE' }),
      () => {
        const db = readBrowserFallback();
        db.goals = db.goals.filter((g) => g.id !== gid);
        writeBrowserFallback(db);
        return { deleted: true };
      },
    )) as unknown;
  }

  // ---- Preferences & i18n ----
  if (path === '/api/v1/preferences/regions') {
    return [
      { id: 'local', name: 'Local Device', description: 'Local Rust engine only' },
      { id: 'cn', name: 'China Mainland', description: 'Connect remote backend in Settings' },
      { id: 'global', name: 'Global', description: 'Connect remote backend in Settings' },
    ];
  }
  if (path === '/api/v1/preferences') {
    const db = readBrowserFallback();
    const current = db.prefs ?? {
      region: 'local',
      titleModel: 'auto',
      compactionModel: 'auto',
      memoryModel: 'auto',
      utilityModel: 'auto',
      contextCompactThresholdPct: 75,
    };
    if (method === 'PUT') {
      const updated = {
        region: String(body.region ?? current.region),
        titleModel: String(body.titleModel ?? current.titleModel),
        compactionModel: String(body.compactionModel ?? current.compactionModel),
        memoryModel: String(body.memoryModel ?? current.memoryModel),
        utilityModel: String(body.utilityModel ?? current.utilityModel),
        contextCompactThresholdPct: Number(
          body.contextCompactThresholdPct ?? current.contextCompactThresholdPct,
        ),
      };
      db.prefs = updated;
      writeBrowserFallback(db);
      return { region: updated.region, auxiliaryModels: updated };
    }
    return { region: current.region, auxiliaryModels: current };
  }
  if (path === '/api/v1/appearance/preferences') {
    if (method === 'PUT') {
      const nextLocale =
        typeof body.locale === 'string' && VALID_LOCALES.includes(body.locale as LocaleCode)
          ? (body.locale as LocaleCode)
          : undefined;
      const nextMode = typeof body.themeMode === 'string' ? body.themeMode : undefined;
      const nextThemeId = typeof body.themeId === 'string' ? body.themeId : undefined;
      try {
        if (nextLocale) {
          localStorage.setItem('mateone.locale', nextLocale);
          localStorage.setItem('mateone.localeUpdatedAt', String(Date.now()));
        }
        if (nextMode) localStorage.setItem('mateone.themeMode', nextMode);
        if (nextThemeId) localStorage.setItem('mateone.themeId', nextThemeId);
      } catch {
        // ignore storage restrictions
      }
      return await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch('/v1/local-store/appearance', {
            method: 'PUT',
            body: JSON.stringify({
              ...(nextLocale ? { locale: nextLocale } : {}),
              ...(nextMode ? { themeMode: nextMode } : {}),
              ...(nextThemeId ? { themeId: nextThemeId } : {}),
            }),
          }),
        () => ({
          ok: true,
          locale: nextLocale ?? readStoredLocale(),
          themeMode: nextMode ?? readStoredThemeMode(),
          themeId: nextThemeId ?? readStoredThemeId(),
        }),
      );
    }
    return await withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch('/v1/local-store/appearance'),
      () => ({
        ok: true,
        locale: readStoredLocale(),
        themeMode: readStoredThemeMode(),
        themeId: readStoredThemeId(),
      }),
    );
  }
  if (path === '/api/v1/i18n/messages') {
    return { messages: {} };
  }

  // ---- IM Hub & Gateway ----
  if (path.startsWith('/api/v1/im/')) {
    const imResult = await handleLocalImApiRequest(path, method, body);
    if (imResult.handled) return imResult.data;
  }

  // ---- Local Offline Schedules ----
  if (path.startsWith('/api/v1/schedules')) {
    const schedResult = await handleLocalScheduleApiRequest(`${path}${url.search}`, method, body);
    if (schedResult.handled) return schedResult.data;
  }

  // ---- Explicit Cloud-Only Endpoints ----
  throw new Error(translate(readStoredLocale(), 'localStore.cloudOnlyEndpoint', { path }));
}
