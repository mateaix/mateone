export type McpTransportKind = 'stdio' | 'streamable_http' | 'sse';

export interface McpEnvRow {
  key: string;
  value: string;
  secret?: boolean;
}

export interface CachedMcpToolView {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerView {
  id: string;
  name: string;
  transport: string;
  endpointOrCommand: string;
  hasEnvSecret: boolean;
  envKeys?: string[];
  enabled: boolean;
  createdAt: number;
  lastProbeStatus?: 'connected' | 'error' | null;
  lastProbeError?: string | null;
  lastProbedAt?: number | null;
  cachedTools?: CachedMcpToolView[];
}

export interface McpProbeResponse {
  ok: boolean;
  latencyMs: number;
  tools: CachedMcpToolView[];
  error?: string | null;
  server?: McpServerView | null;
}

export const MATEONE_MCP_UPDATED_EVENT = 'mateone:mcp-updated';

export function notifyMcpServersUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MATEONE_MCP_UPDATED_EVENT));
  }
}

export interface McpDuplicateConflict {
  id: string;
  mateoneId: string;
  mateoneName: string;
  mateoneEndpoint: string;
  nativeSource: string;
  nativeSourceLabel: string;
  nativeName: string;
  nativeEndpoint: string;
  reason: 'endpoint' | 'package' | 'name';
  affectsCli: boolean;
}

export interface DiscoveredLocalMcpItem {
  source: string;
  sourceLabel: string;
  sourcePath: string;
  name: string;
  transport: McpTransportKind;
  endpointOrCommand: string;
  hasEnvSecret: boolean;
  envKeys: string[];
  alreadyImported: boolean;
}

export interface ParsedMcpEntry {
  name: string;
  transport: McpTransportKind;
  endpointOrCommand: string;
  env: Record<string, string>;
}

export interface GuidedTemplateField {
  key: string;
  kind: 'env' | 'arg_dir' | 'postgres_url';
  labelZh: string;
  labelEn: string;
  placeholder: string;
  helpZh: string;
  helpEn: string;
  secret: boolean;
  defaultValue: string;
}

export interface CatalogMcpTemplateLike {
  id: string;
  name: string;
  nameZh?: string;
  transport: string;
  endpointOrCommand: string;
  envHint?: string;
}

export function shellQuoteArg(arg: string): string {
  if (arg === '') return '""';
  if (/[\s"'\\]/.test(arg)) {
    return `"${arg.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return arg;
}

function stripFencesAndTrailingCommas(raw: string): string {
  let text = raw.trim();
  const fence = text.match(/^```(?:json|jsonc)?\s*([\s\S]*?)\s*```$/i);
  if (fence) text = fence[1].trim();
  // Remove trailing commas before } or ] (common in pasted config snippets)
  text = text.replace(/,\s*([}\]])/g, '$1');
  return text;
}

function detectHttpTransport(url: string, explicitType?: string): McpTransportKind {
  const norm = (explicitType || '').trim().toLowerCase();
  if (norm === 'sse') return 'sse';
  if (norm === 'http' || norm === 'streamable_http' || norm === 'streamable-http') {
    return 'streamable_http';
  }
  return /\/sse(\b|[/?#])/i.test(url) ? 'sse' : 'streamable_http';
}

function isServerSpecObject(val: unknown): val is Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.command === 'string' ||
    typeof obj.url === 'string' ||
    typeof obj.serverUrl === 'string' ||
    typeof obj.httpUrl === 'string'
  );
}

function convertSpecEntry(name: string, obj: Record<string, unknown>): ParsedMcpEntry | null {
  if (obj.disabled === true || obj.enabled === false) return null;
  const env: Record<string, string> = {};
  for (const bagKey of ['env', 'headers'] as const) {
    const bag = obj[bagKey];
    if (bag && typeof bag === 'object' && !Array.isArray(bag)) {
      for (const [k, v] of Object.entries(bag as Record<string, unknown>)) {
        const cleanKey = k.trim();
        if (!cleanKey || v === null || v === undefined) continue;
        env[cleanKey] = typeof v === 'string' ? v : String(v);
      }
    }
  }
  const explicitType =
    typeof obj.type === 'string'
      ? obj.type
      : typeof obj.transport === 'string'
        ? obj.transport
        : undefined;
  const url =
    typeof obj.url === 'string'
      ? obj.url.trim()
      : typeof obj.serverUrl === 'string'
        ? obj.serverUrl.trim()
        : typeof obj.httpUrl === 'string'
          ? obj.httpUrl.trim()
          : '';
  if (url) {
    return {
      name: name.trim(),
      transport: detectHttpTransport(url, explicitType),
      endpointOrCommand: url,
      env,
    };
  }
  const cmd = typeof obj.command === 'string' ? obj.command.trim() : '';
  if (!cmd) return null;
  const parts = [shellQuoteArg(cmd)];
  if (Array.isArray(obj.args)) {
    for (const a of obj.args) {
      if (typeof a === 'string') parts.push(shellQuoteArg(a));
    }
  }
  return {
    name: name.trim(),
    transport: 'stdio',
    endpointOrCommand: parts.join(' '),
    env,
  };
}

export function parsePastedMcpJson(raw: string): { entries: ParsedMcpEntry[]; error?: string } {
  const cleaned = stripFencesAndTrailingCommas(raw);
  if (!cleaned) return { entries: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (e) {
    return {
      entries: [],
      error: e instanceof Error ? e.message : 'Invalid JSON',
    };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { entries: [], error: 'Expected a JSON object describing MCP server(s).' };
  }
  const root = parsed as Record<string, unknown>;
  const entries: ParsedMcpEntry[] = [];

  const wrapped =
    root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : root.servers && typeof root.servers === 'object' && !Array.isArray(root.servers)
        ? (root.servers as Record<string, unknown>)
        : null;

  if (wrapped) {
    for (const [name, spec] of Object.entries(wrapped)) {
      if (isServerSpecObject(spec)) {
        const entry = convertSpecEntry(name, spec);
        if (entry) entries.push(entry);
      }
    }
  } else if (isServerSpecObject(root)) {
    const inferredName =
      typeof root.name === 'string' && root.name.trim() ? root.name.trim() : 'custom-mcp';
    const entry = convertSpecEntry(inferredName, root);
    if (entry) entries.push(entry);
  } else {
    for (const [name, spec] of Object.entries(root)) {
      if (isServerSpecObject(spec)) {
        const entry = convertSpecEntry(name, spec);
        if (entry) entries.push(entry);
      }
    }
  }

  if (entries.length === 0) {
    return {
      entries: [],
      error: 'No valid MCP server entries found (expected "command" or "url").',
    };
  }
  return { entries };
}

export function buildGuidedFieldsForTemplate(
  template: CatalogMcpTemplateLike,
  workspaceRoot?: string,
): GuidedTemplateField[] {
  if (template.id === 'mcp-github') {
    return [
      {
        key: 'GITHUB_PERSONAL_ACCESS_TOKEN',
        kind: 'env',
        labelZh: 'GitHub 访问令牌 (PAT)',
        labelEn: 'GitHub Personal Access Token',
        placeholder: 'ghp_xxxxxxxxxxxxxxxxxxxx',
        helpZh: '在 GitHub Settings → Developer settings → Tokens 创建（仅需勾选 repo / read:org）。',
        helpEn: 'Create a token under GitHub Settings → Developer settings → Tokens.',
        secret: true,
        defaultValue: '',
      },
    ];
  }
  if (template.id === 'mcp-filesystem') {
    return [
      {
        key: 'ROOT_DIR',
        kind: 'arg_dir',
        labelZh: '允许访问的目录路径',
        labelEn: 'Allowed directory path',
        placeholder: '/Users/you/Projects/my-app',
        helpZh: '为了安全，该服务只会读写你指定的目录及其子目录。',
        helpEn: 'For safety, this server can only access the selected directory.',
        secret: false,
        defaultValue: workspaceRoot?.trim() || '.',
      },
    ];
  }
  if (template.id === 'mcp-postgres') {
    return [
      {
        key: 'POSTGRES_URL',
        kind: 'postgres_url',
        labelZh: 'PostgreSQL 连接地址',
        labelEn: 'PostgreSQL connection URL',
        placeholder: 'postgresql://readonly:pass@127.0.0.1:5432/mydb',
        helpZh: '建议使用只读账号连接，MateOne 仅用于结构检查与只读分析查询。',
        helpEn: 'Use a read-only database role when possible.',
        secret: true,
        defaultValue: '',
      },
    ];
  }
  if (template.envHint?.trim()) {
    try {
      const obj = JSON.parse(template.envHint) as Record<string, unknown>;
      return Object.entries(obj).map(([k, v]) => ({
        key: k,
        kind: 'env',
        labelZh: k,
        labelEn: k,
        placeholder: typeof v === 'string' ? v : '',
        helpZh: '将安全保存在本机配置中，不会暴露给前端或远程服务。',
        helpEn: 'Stored locally and never returned in API responses.',
        secret: /token|key|secret|password|auth/i.test(k),
        defaultValue: '',
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export function applyGuidedFieldsToCommandAndEnv(
  baseCommand: string,
  fields: readonly GuidedTemplateField[],
  values: Record<string, string>,
): { endpointOrCommand: string; envRows: McpEnvRow[] } {
  let command = baseCommand.trim();
  const envRows: McpEnvRow[] = [];

  for (const field of fields) {
    const val = (values[field.key] ?? '').trim();
    if (field.kind === 'arg_dir') {
      const targetDir = val || '.';
      if (command.includes('@modelcontextprotocol/server-filesystem')) {
        command = `npx -y @modelcontextprotocol/server-filesystem ${shellQuoteArg(targetDir)}`;
      }
      continue;
    }
    if (field.kind === 'postgres_url') {
      if (val) {
        if (command.includes('@modelcontextprotocol/server-postgres')) {
          command = `npx -y @modelcontextprotocol/server-postgres ${shellQuoteArg(val)}`;
        }
        envRows.push({ key: field.key, value: val, secret: true });
      }
      continue;
    }
    if (val) {
      envRows.push({ key: field.key, value: val, secret: field.secret });
    }
  }
  return { endpointOrCommand: command, envRows };
}

export function envRowsToJson(rows: readonly McpEnvRow[]): string | undefined {
  const map: Record<string, string> = {};
  for (const row of rows) {
    const k = row.key.trim();
    const v = row.value.trim();
    if (k && v) map[k] = v;
  }
  return Object.keys(map).length > 0 ? JSON.stringify(map) : undefined;
}
