import { runtimeStoreFetch, withRuntimeOrBrowserFallback } from './localWorkspaceTypes';

const BROWSER_MARKETPLACE_KEY = 'mateone.localMarketplace.v1';

interface BrowserMarketplaceState {
  plugins: Array<Record<string, unknown>>;
  skills: Array<Record<string, unknown>>;
  mcpServers: Array<Record<string, unknown>>;
}

function readBrowserMarketplace(): BrowserMarketplaceState {
  try {
    const raw = localStorage.getItem(BROWSER_MARKETPLACE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BrowserMarketplaceState>;
      return {
        plugins: Array.isArray(parsed.plugins) ? parsed.plugins : [],
        skills: Array.isArray(parsed.skills) ? parsed.skills : [],
        mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return { plugins: [], skills: [], mcpServers: [] };
}

function writeBrowserMarketplace(next: BrowserMarketplaceState): void {
  try {
    localStorage.setItem(BROWSER_MARKETPLACE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export async function handleLocalMarketplaceApiRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
  rawQuery = '',
): Promise<{ handled: boolean; data?: unknown }> {
  if (path === '/api/v1/marketplace/catalog' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/marketplace/catalog'),
      () => ({ plugins: [], skills: [], mcpTemplates: [] }),
    );
    return { handled: true, data };
  }

  // ---- Plugins ----
  if (path === '/api/v1/plugins' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/plugins'),
      () => readBrowserMarketplace().plugins,
    );
    return { handled: true, data };
  }
  if (path === '/api/v1/plugins' && method === 'POST') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/plugins', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserMarketplace();
        const item = {
          id: `lplg_${Math.random().toString(36).slice(2, 10)}`,
          pluginId: String(body.pluginId || ''),
          name: String(body.name || body.pluginId || 'Plugin'),
          version: String(body.version || '1.0.0'),
          schemaVersion: Number(body.schemaVersion ?? 3),
          manifestJson: String(body.manifestJson || '{}'),
          enabled: body.enabled !== false,
          createdAt: Date.now(),
        };
        db.plugins.unshift(item);
        writeBrowserMarketplace(db);
        return item;
      },
    );
    return { handled: true, data };
  }
  const pluginMatch = path.match(/^\/api\/v1\/plugins\/([^/]+)$/);
  if (pluginMatch) {
    const pid = decodeURIComponent(pluginMatch[1]);
    if (method === 'PATCH') {
      const data = await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/plugins/${encodeURIComponent(pid)}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserMarketplace();
          const idx = db.plugins.findIndex((p) => p.id === pid || p.pluginId === pid);
          if (idx >= 0) {
            db.plugins[idx] = { ...db.plugins[idx], enabled: Boolean(body.enabled) };
            writeBrowserMarketplace(db);
            return db.plugins[idx];
          }
          return null;
        },
      );
      return { handled: true, data };
    }
    if (method === 'DELETE') {
      const data = await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/plugins/${encodeURIComponent(pid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserMarketplace();
          db.plugins = db.plugins.filter((p) => p.id !== pid && p.pluginId !== pid);
          writeBrowserMarketplace(db);
          return null;
        },
      );
      return { handled: true, data };
    }
  }

  // ---- Skills ----
  if (path === '/api/v1/skills' && method === 'GET') {
    const suffix = rawQuery ? rawQuery : '';
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch(`/v1/local-store/skills${suffix}`),
      () => readBrowserMarketplace().skills,
    );
    return { handled: true, data };
  }
  if (path === '/api/v1/skills' && method === 'POST') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/skills', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserMarketplace();
        const slug = String(body.slug || '');
        const existingIdx = db.skills.findIndex((s) => s.slug === slug);
        if (existingIdx >= 0) {
          db.skills[existingIdx] = {
            ...db.skills[existingIdx],
            name: String(body.name || db.skills[existingIdx].name),
            summary: String(body.summary ?? db.skills[existingIdx].summary),
            contentMarkdown: String(body.contentMarkdown ?? db.skills[existingIdx].contentMarkdown),
            tagsJson: body.tagsJson ? String(body.tagsJson) : db.skills[existingIdx].tagsJson,
            author: String(body.author || db.skills[existingIdx].author),
          };
          writeBrowserMarketplace(db);
          return db.skills[existingIdx];
        }
        const item = {
          id: `lskl_${Math.random().toString(36).slice(2, 10)}`,
          slug,
          name: String(body.name || slug || 'Skill'),
          summary: String(body.summary || ''),
          contentMarkdown: String(body.contentMarkdown || ''),
          tagsJson: body.tagsJson ? String(body.tagsJson) : '[]',
          author: String(body.author || 'local-user'),
          downloads: 1,
          createdAt: Date.now(),
        };
        db.skills.unshift(item);
        writeBrowserMarketplace(db);
        return item;
      },
    );
    return { handled: true, data };
  }
  const skillInstallMatch = path.match(/^\/api\/v1\/skills\/([^/]+)\/install$/);
  if (skillInstallMatch && method === 'POST') {
    const sid = decodeURIComponent(skillInstallMatch[1]);
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch(`/v1/local-store/skills/${encodeURIComponent(sid)}/install`, {
          method: 'POST',
        }),
      () => null,
    );
    return { handled: true, data };
  }
  const skillIdMatch = path.match(/^\/api\/v1\/skills\/([^/]+)$/);
  if (skillIdMatch) {
    const sid = decodeURIComponent(skillIdMatch[1]);
    if (method === 'GET') {
      const data = await withRuntimeOrBrowserFallback<unknown>(
        () => runtimeStoreFetch(`/v1/local-store/skills/${encodeURIComponent(sid)}`),
        () => readBrowserMarketplace().skills.find((s) => s.slug === sid || s.id === sid) ?? null,
      );
      return { handled: true, data };
    }
    if (method === 'DELETE') {
      const data = await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/skills/${encodeURIComponent(sid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserMarketplace();
          db.skills = db.skills.filter((s) => s.id !== sid && s.slug !== sid);
          writeBrowserMarketplace(db);
          return null;
        },
      );
      return { handled: true, data };
    }
  }

  // ---- MCP Servers & App View States / Ghost Cards ----
  if (path === '/api/v1/mcp/duplicates' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/mcp/duplicates'),
      () => [],
    );
    return { handled: true, data };
  }
  if (path === '/api/v1/mcp/discover-local' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/mcp/discover-local'),
      () => [],
    );
    return { handled: true, data };
  }
  if (path === '/api/v1/mcp/import-local' && method === 'POST') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/mcp/import-local', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => ({ imported: [], count: 0 }),
    );
    return { handled: true, data };
  }
  if (path === '/api/v1/mcp/servers' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/mcp/servers'),
      () => readBrowserMarketplace().mcpServers,
    );
    return { handled: true, data };
  }
  if (path === '/api/v1/mcp/servers' && method === 'POST') {
    const data = await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/mcp/servers', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserMarketplace();
        const item = {
          id: `lmcp_${Math.random().toString(36).slice(2, 10)}`,
          name: String(body.name || 'MCP Server'),
          transport: String(body.transport || 'stdio'),
          endpointOrCommand: String(body.endpointOrCommand || ''),
          hasEnvSecret: Boolean(body.envJson),
          enabled: body.enabled !== false,
          createdAt: Date.now(),
        };
        db.mcpServers.unshift(item);
        writeBrowserMarketplace(db);
        return item;
      },
    );
    return { handled: true, data };
  }
  const mcpActionMatch = path.match(/^\/api\/v1\/mcp\/servers\/([^/]+)\/(test|call)$/);
  if (mcpActionMatch && method === 'POST') {
    const mid = decodeURIComponent(mcpActionMatch[1]);
    const action = mcpActionMatch[2];
    const data = await runtimeStoreFetch(
      `/v1/local-store/mcp/servers/${encodeURIComponent(mid)}/${action}`,
      {
        method: 'POST',
        body: JSON.stringify(action === 'test' ? {} : body),
      },
    );
    return { handled: true, data };
  }
  const mcpIdMatch = path.match(/^\/api\/v1\/mcp\/servers\/([^/]+)$/);
  if (mcpIdMatch) {
    const mid = decodeURIComponent(mcpIdMatch[1]);
    if (method === 'PUT') {
      const data = await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/mcp/servers/${encodeURIComponent(mid)}`, {
            method: 'PUT',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserMarketplace();
          const idx = db.mcpServers.findIndex((m) => m.id === mid);
          if (idx >= 0) {
            db.mcpServers[idx] = {
              ...db.mcpServers[idx],
              name: String(body.name || db.mcpServers[idx].name),
              transport: String(body.transport || db.mcpServers[idx].transport),
              endpointOrCommand: String(
                body.endpointOrCommand || db.mcpServers[idx].endpointOrCommand,
              ),
              hasEnvSecret: body.clearEnvSecret
                ? false
                : Boolean(body.envJson) || db.mcpServers[idx].hasEnvSecret,
              enabled:
                typeof body.enabled === 'boolean' ? body.enabled : db.mcpServers[idx].enabled,
            };
            writeBrowserMarketplace(db);
            return db.mcpServers[idx];
          }
          return null;
        },
      );
      return { handled: true, data };
    }
    if (method === 'PATCH') {
      const data = await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/mcp/servers/${encodeURIComponent(mid)}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserMarketplace();
          const idx = db.mcpServers.findIndex((m) => m.id === mid);
          if (idx >= 0) {
            db.mcpServers[idx] = { ...db.mcpServers[idx], enabled: Boolean(body.enabled) };
            writeBrowserMarketplace(db);
            return db.mcpServers[idx];
          }
          return null;
        },
      );
      return { handled: true, data };
    }
    if (method === 'DELETE') {
      const data = await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/mcp/servers/${encodeURIComponent(mid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserMarketplace();
          db.mcpServers = db.mcpServers.filter((m) => m.id !== mid);
          writeBrowserMarketplace(db);
          return null;
        },
      );
      return { handled: true, data };
    }
  }
  if (path === '/api/v1/mcp/view-states' || path.startsWith('/api/v1/ghost-cards')) {
    return { handled: true, data: method === 'GET' ? [] : body };
  }

  return { handled: false };
}
