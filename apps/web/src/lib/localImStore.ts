import {
  maskKey,
  OFFLINE_IM_PLATFORMS,
  readBrowserFallback,
  runtimeStoreFetch,
  withRuntimeOrBrowserFallback,
  writeBrowserFallback,
  type StoredImBindingRecord,
  type StoredImDefaultsRecord,
  type StoredImMessageRecord,
} from './localWorkspaceTypes';

export async function handleLocalImApiRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ handled: true; data: unknown } | { handled: false }> {
  if (path === '/api/v1/im/platforms' && method === 'GET') {
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () => runtimeStoreFetch('/v1/local-store/im/platforms'),
        () => OFFLINE_IM_PLATFORMS,
      ),
    };
  }
  if (path === '/api/v1/im/defaults') {
    if (method === 'PUT' || method === 'POST') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () =>
            runtimeStoreFetch('/v1/local-store/im/defaults', {
              method: 'PUT',
              body: JSON.stringify(body),
            }),
          () => {
            const db = readBrowserFallback();
            const current = db.imDefaults ?? {
              defaultBotId: null,
              defaultWorkingDir: null,
              groupPolicy: 'mention_only',
              autoChunk: true,
            };
            const updated: StoredImDefaultsRecord = {
              defaultBotId:
                body.defaultBotId === undefined
                  ? current.defaultBotId
                  : body.defaultBotId
                    ? String(body.defaultBotId)
                    : null,
              defaultWorkingDir:
                body.defaultWorkingDir === undefined
                  ? current.defaultWorkingDir
                  : body.defaultWorkingDir
                    ? String(body.defaultWorkingDir)
                    : null,
              groupPolicy: String(body.groupPolicy ?? current.groupPolicy),
              autoChunk:
                body.autoChunk === undefined ? current.autoChunk : Boolean(body.autoChunk),
            };
            db.imDefaults = updated;
            writeBrowserFallback(db);
            return updated;
          },
        ),
      };
    }
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () => runtimeStoreFetch('/v1/local-store/im/defaults'),
        () =>
          readBrowserFallback().imDefaults ?? {
            defaultBotId: null,
            defaultWorkingDir: null,
            groupPolicy: 'mention_only',
            autoChunk: true,
          },
      ),
    };
  }
  if (path === '/api/v1/im/bindings') {
    if (method === 'GET') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () => runtimeStoreFetch('/v1/local-store/im/bindings'),
          () =>
            (readBrowserFallback().imBindings ?? []).map(({ credentialsSecret: _sec, ...pub }) => pub),
        ),
      };
    }
    if (method === 'POST') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () =>
            runtimeStoreFetch('/v1/local-store/im/bindings', {
              method: 'POST',
              body: JSON.stringify(body),
            }),
          () => {
            const db = readBrowserFallback();
            const now = Date.now();
            const secret = body.credentials ? String(body.credentials).trim() : '';
            const defaults = db.imDefaults ?? {
              defaultBotId: null,
              defaultWorkingDir: null,
              groupPolicy: 'mention_only',
              autoChunk: true,
            };
            const created: StoredImBindingRecord = {
              id: `imb_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              accountId: 'local-device',
              platform: String(body.platform ?? 'feishu').trim().toLowerCase(),
              externalChannelId: String(body.externalChannelId ?? '').trim(),
              sessionId: body.sessionId ? String(body.sessionId) : `im_sess_${now.toString(36)}`,
              botId: body.botId ? String(body.botId) : defaults.defaultBotId,
              workingDir: body.workingDir ? String(body.workingDir) : defaults.defaultWorkingDir,
              groupPolicy: String(body.groupPolicy ?? defaults.groupPolicy),
              credentialsMasked: maskKey(secret),
              credentialsSecret: secret || null,
              syncCursor: null,
              enabled: true,
              createdAt: now,
              updatedAt: now,
            };
            db.imBindings = [created, ...(db.imBindings ?? [])];
            writeBrowserFallback(db);
            const { credentialsSecret: _sec, ...pub } = created;
            return pub;
          },
        ),
      };
    }
  }
  const imBindingMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)$/);
  if (imBindingMatch) {
    const bid = decodeURIComponent(imBindingMatch[1]);
    if (method === 'PATCH') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () =>
            runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}`, {
              method: 'PATCH',
              body: JSON.stringify(body),
            }),
          () => {
            const db = readBrowserFallback();
            const list = db.imBindings ?? [];
            const idx = list.findIndex((b) => b.id === bid);
            if (idx < 0) throw new Error('IM binding not found');
            const cur = list[idx];
            const nextSecret =
              body.credentials === undefined
                ? cur.credentialsSecret
                : body.credentials
                  ? String(body.credentials).trim()
                  : null;
            const updated: StoredImBindingRecord = {
              ...cur,
              botId:
                body.botId === undefined ? cur.botId : body.botId ? String(body.botId) : null,
              workingDir:
                body.workingDir === undefined
                  ? cur.workingDir
                  : body.workingDir
                    ? String(body.workingDir)
                    : null,
              groupPolicy: body.groupPolicy ? String(body.groupPolicy) : cur.groupPolicy,
              enabled: body.enabled === undefined ? cur.enabled : Boolean(body.enabled),
              credentialsSecret: nextSecret,
              credentialsMasked: maskKey(nextSecret),
              updatedAt: Date.now(),
            };
            list[idx] = updated;
            db.imBindings = list;
            writeBrowserFallback(db);
            const { credentialsSecret: _sec, ...pub } = updated;
            return pub;
          },
        ),
      };
    }
    if (method === 'DELETE') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () =>
            runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}`, {
              method: 'DELETE',
            }),
          () => {
            const db = readBrowserFallback();
            db.imBindings = (db.imBindings ?? []).filter((b) => b.id !== bid);
            if (db.imMessages) delete db.imMessages[bid];
            writeBrowserFallback(db);
            return { deleted: true };
          },
        ),
      };
    }
  }
  const imTestMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/test$/);
  if (imTestMatch && method === 'POST') {
    const bid = decodeURIComponent(imTestMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/test`, {
            method: 'POST',
          }),
        () => ({
          ok: true,
          mode: 'simulated',
          detail: 'Local Rust daemon offline; browser fallback simulated test passed',
        }),
      ),
    };
  }
  const imOutboundMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/outbound$/);
  if (imOutboundMatch && method === 'POST') {
    const bid = decodeURIComponent(imOutboundMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/outbound`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const msg: StoredImMessageRecord = {
            id: `imm_${now.toString(36)}`,
            bindingId: bid,
            direction: 'outbound',
            externalMessageId: `sim_${now.toString(36)}`,
            senderId: String(body.senderId ?? 'mateone'),
            contentText: String(body.text ?? ''),
            status: 'simulated',
            createdAt: now,
          };
          const map = db.imMessages ?? {};
          map[bid] = [...(map[bid] ?? []), msg];
          db.imMessages = map;
          writeBrowserFallback(db);
          return [msg];
        },
      ),
    };
  }
  const imInboundMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/inbound$/);
  if (imInboundMatch && method === 'POST') {
    const bid = decodeURIComponent(imInboundMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/inbound`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const msg: StoredImMessageRecord = {
            id: `imm_${now.toString(36)}`,
            bindingId: bid,
            direction: 'inbound',
            externalMessageId: String(body.externalMessageId ?? `in_${now.toString(36)}`),
            senderId: String(body.senderId ?? 'im-user'),
            contentText: String(body.text ?? body.contentText ?? ''),
            status: 'received',
            createdAt: now,
          };
          const map = db.imMessages ?? {};
          map[bid] = [...(map[bid] ?? []), msg];
          db.imMessages = map;
          writeBrowserFallback(db);
          return msg;
        },
      ),
    };
  }
  const imMessagesMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/messages$/);
  if (imMessagesMatch && method === 'GET') {
    const bid = decodeURIComponent(imMessagesMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () => runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/messages`),
        () => readBrowserFallback().imMessages?.[bid] ?? [],
      ),
    };
  }

  return { handled: false };
}
