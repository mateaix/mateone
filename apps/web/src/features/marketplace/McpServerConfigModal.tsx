import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FolderOpen,
  Lock,
  Plus,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiInput,
  UiModal,
  UiSegmentedControl,
  UiStatusBadge,
  UiTextarea,
} from '../../components/ui';
import {
  applyGuidedFieldsToCommandAndEnv,
  buildGuidedFieldsForTemplate,
  envRowsToJson,
  parsePastedMcpJson,
  type CatalogMcpTemplateLike,
  type DiscoveredLocalMcpItem,
  type GuidedTemplateField,
  type McpEnvRow,
  type McpServerView,
  type McpTransportKind,
} from './mcpConfigParser';

export type McpConfigModalMode = 'form' | 'paste' | 'import';

const PASTE_EXAMPLE = `{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp@latest"]
    }
  }
}`;

export function McpServerConfigModal({
  open,
  initialMode,
  editingServer,
  template,
  workspaceRoot,
  onClose,
  onSaved,
  onImportedMany,
}: {
  open: boolean;
  initialMode: McpConfigModalMode;
  editingServer?: McpServerView | null;
  template?: CatalogMcpTemplateLike | null;
  workspaceRoot?: string;
  onClose: () => void;
  onSaved: (saved: McpServerView, autoTest: boolean) => void;
  onImportedMany: (count: number, autoTestIds: string[]) => void;
}) {
  const { t, locale } = useI18n();
  const preferZh = locale.toLowerCase().startsWith('zh');

  const [mode, setMode] = useState<McpConfigModalMode>(initialMode);
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<McpTransportKind>('stdio');
  const [endpoint, setEndpoint] = useState('');
  const [envRows, setEnvRows] = useState<McpEnvRow[]>([]);
  const [revealedKeys, setRevealedKeys] = useState<Record<number, boolean>>({});
  const [clearEnvSecret, setClearEnvSecret] = useState(false);
  const [guidedValues, setGuidedValues] = useState<Record<string, string>>({});
  const [showAdvancedCmd, setShowAdvancedCmd] = useState(false);

  const [pasteText, setPasteText] = useState('');
  const [discovered, setDiscovered] = useState<DiscoveredLocalMcpItem[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [selectedImportKeys, setSelectedImportKeys] = useState<Set<string>>(new Set());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guidedFields: GuidedTemplateField[] = useMemo(() => {
    if (!template || editingServer) return [];
    return buildGuidedFieldsForTemplate(template, workspaceRoot);
  }, [template, editingServer, workspaceRoot]);

  const pasteResult = useMemo(() => parsePastedMcpJson(pasteText), [pasteText]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);
    setClearEnvSecret(false);
    setRevealedKeys({});
    setMode(editingServer || template ? 'form' : initialMode);

    if (editingServer) {
      setName(editingServer.name);
      setTransport((editingServer.transport as McpTransportKind) || 'stdio');
      setEndpoint(editingServer.endpointOrCommand);
      setEnvRows([]);
      setGuidedValues({});
      setShowAdvancedCmd(true);
    } else if (template) {
      const fields = buildGuidedFieldsForTemplate(template, workspaceRoot);
      const defaults: Record<string, string> = {};
      for (const f of fields) defaults[f.key] = f.defaultValue;
      setName(preferZh && template.nameZh ? template.nameZh : template.name);
      setTransport((template.transport as McpTransportKind) || 'stdio');
      setEndpoint(template.endpointOrCommand);
      setEnvRows([]);
      setGuidedValues(defaults);
      setShowAdvancedCmd(fields.length === 0);
    } else {
      setName('');
      setTransport('stdio');
      setEndpoint('');
      setEnvRows([{ key: '', value: '', secret: true }]);
      setGuidedValues({});
      setShowAdvancedCmd(true);
    }
    setPasteText('');
  }, [open, initialMode, editingServer, template, workspaceRoot, preferZh]);

  async function scanLocalConfigs() {
    setDiscoverLoading(true);
    setError(null);
    try {
      const items = await apiRequest<DiscoveredLocalMcpItem[]>('/api/v1/mcp/discover-local');
      const list = Array.isArray(items) ? items : [];
      setDiscovered(list);
      const next = new Set<string>();
      for (const item of list) {
        if (!item.alreadyImported) next.add(`${item.source}::${item.name}`);
      }
      setSelectedImportKeys(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setDiscoverLoading(false);
    }
  }

  useEffect(() => {
    if (open && mode === 'import' && !editingServer && !template) {
      void scanLocalConfigs();
    }
  }, [open, mode, editingServer, template]);

  async function handleSaveForm() {
    const cleanName = name.trim();
    if (!cleanName) {
      setError(t('marketplace.mcpNameRequired'));
      return;
    }

    let finalEndpoint = endpoint.trim();
    let finalEnvJson: string | undefined;

    if (guidedFields.length > 0 && !showAdvancedCmd) {
      const applied = applyGuidedFieldsToCommandAndEnv(endpoint, guidedFields, guidedValues);
      finalEndpoint = applied.endpointOrCommand;
      finalEnvJson = envRowsToJson(applied.envRows);
    } else if (guidedFields.length > 0) {
      const applied = applyGuidedFieldsToCommandAndEnv(endpoint, guidedFields, guidedValues);
      finalEndpoint = applied.endpointOrCommand;
      finalEnvJson = envRowsToJson([...applied.envRows, ...envRows]);
    } else {
      finalEnvJson = envRowsToJson(envRows);
    }

    if (!finalEndpoint) {
      setError(t('marketplace.mcpEndpointRequired'));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      if (editingServer) {
        const saved = await apiRequest<McpServerView>(`/api/v1/mcp/servers/${editingServer.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: cleanName,
            transport,
            endpointOrCommand: finalEndpoint,
            envJson: finalEnvJson ?? null,
            clearEnvSecret: clearEnvSecret || undefined,
            enabled: editingServer.enabled,
          }),
        });
        onSaved(saved, true);
        onClose();
      } else {
        const created = await apiRequest<McpServerView>('/api/v1/mcp/servers', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            transport,
            endpointOrCommand: finalEndpoint,
            envJson: finalEnvJson ?? null,
            enabled: true,
          }),
        });
        onSaved(created, true);
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleImportPaste() {
    if (pasteResult.entries.length === 0) {
      setError(pasteResult.error || t('marketplace.mcpPasteEmpty'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const ids: string[] = [];
      for (const entry of pasteResult.entries) {
        const envJson =
          Object.keys(entry.env).length > 0 ? JSON.stringify(entry.env) : null;
        const created = await apiRequest<McpServerView>('/api/v1/mcp/servers', {
          method: 'POST',
          body: JSON.stringify({
            name: entry.name,
            transport: entry.transport,
            endpointOrCommand: entry.endpointOrCommand,
            envJson,
            enabled: true,
          }),
        });
        ids.push(created.id);
      }
      onImportedMany(ids.length, ids);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleImportLocal() {
    const items = discovered
      .filter((d) => selectedImportKeys.has(`${d.source}::${d.name}`))
      .map((d) => ({ source: d.source, name: d.name }));
    if (items.length === 0) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ imported: McpServerView[]; count: number }>(
        '/api/v1/mcp/import-local',
        {
          method: 'POST',
          body: JSON.stringify({ items }),
        },
      );
      const ids = (res.imported ?? []).map((s) => s.id);
      onImportedMany(res.count ?? ids.length, ids);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Local import failed');
    } finally {
      setSubmitting(false);
    }
  }

  const title = editingServer
    ? t('marketplace.mcpEditTitle', { name: editingServer.name })
    : template
      ? t('marketplace.mcpWizardTitle', { name: preferZh && template.nameZh ? template.nameZh : template.name })
      : t('marketplace.modalMcpTitle');

  const submitLabel =
    mode === 'paste'
      ? t('marketplace.mcpImportAndTestCount', { count: pasteResult.entries.length })
      : mode === 'import'
        ? t('marketplace.mcpImportSelectedCount', { count: selectedImportKeys.size })
        : t('marketplace.mcpSaveAndTest');

  const submitDisabled =
    submitting ||
    (mode === 'paste' && pasteResult.entries.length === 0) ||
    (mode === 'import' && selectedImportKeys.size === 0);

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={title}
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('marketplace.cancel')}
          </button>
          <button
            type="button"
            data-testid="mcp-config-submit"
            disabled={submitDisabled}
            onClick={() => {
              if (mode === 'paste') void handleImportPaste();
              else if (mode === 'import') void handleImportLocal();
              else void handleSaveForm();
            }}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {submitting ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : mode === 'form' ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{submitLabel}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {!editingServer && !template && (
          <UiSegmentedControl<McpConfigModalMode>
            value={mode}
            onChange={(next) => {
              setError(null);
              setMode(next);
            }}
            options={[
              { id: 'form', label: t('marketplace.mcpModeForm') },
              { id: 'paste', label: t('marketplace.mcpModePaste') },
              { id: 'import', label: t('marketplace.mcpModeImport') },
            ]}
          />
        )}

        {error && (
          <div
            className="rounded-xl border px-3 py-2 text-[11px]"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.08)',
              borderColor: 'rgba(239, 68, 68, 0.35)',
              color: 'var(--mo-status-error)',
            }}
          >
            {error}
          </div>
        )}

        {mode === 'form' && (
          <div className="space-y-3.5">
            {guidedFields.length > 0 && (
              <div
                className="space-y-3 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                {guidedFields.map((field, idx) => {
                  const revealed = Boolean(revealedKeys[idx]);
                  return (
                    <div key={field.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                          {preferZh ? field.labelZh : field.labelEn}
                        </span>
                        {field.kind === 'arg_dir' && workspaceRoot && (
                          <button
                            type="button"
                            onClick={() =>
                              setGuidedValues((prev) => ({ ...prev, [field.key]: workspaceRoot }))
                            }
                            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                          >
                            <FolderOpen className="h-2.5 w-2.5" />
                            <span>{t('marketplace.mcpUseCurrentProject')}</span>
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <UiInput
                          type={field.secret && !revealed ? 'password' : 'text'}
                          value={guidedValues[field.key] ?? ''}
                          onChange={(e) =>
                            setGuidedValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          className={field.secret ? 'pr-9 font-mono' : 'font-mono'}
                        />
                        {field.secret && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedKeys((prev) => ({ ...prev, [idx]: !prev[idx] }))
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-[var(--mo-fg-muted)]"
                            aria-label="Toggle secret visibility"
                          >
                            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        )}
                      </div>
                      <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {preferZh ? field.helpZh : field.helpEn}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {guidedFields.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAdvancedCmd((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {showAdvancedCmd ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                <span>{t('marketplace.mcpAdvancedSettings')}</span>
              </button>
            )}

            {showAdvancedCmd && (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('marketplace.fieldServerName')}
                  </span>
                  <UiInput
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="github-mcp"
                  />
                </label>

                <div className="space-y-1">
                  <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('marketplace.fieldTransport')}
                  </span>
                  <UiSegmentedControl<McpTransportKind>
                    value={transport}
                    onChange={setTransport}
                    options={[
                      { id: 'stdio', label: 'stdio (本地)' },
                      { id: 'streamable_http', label: 'HTTP' },
                      { id: 'sse', label: 'SSE' },
                    ]}
                  />
                </div>

                <label className="block space-y-1">
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {transport === 'stdio' ? t('marketplace.mcpCommandLabel') : t('marketplace.mcpUrlLabel')}
                  </span>
                  <UiInput
                    value={endpoint}
                    onChange={(e) => setEndpoint(e.target.value)}
                    placeholder={
                      transport === 'stdio'
                        ? 'npx -y @modelcontextprotocol/server-filesystem .'
                        : 'https://mcp.example.com/mcp'
                    }
                    className="font-mono"
                  />
                </label>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {transport === 'stdio' ? t('marketplace.mcpEnvVarsLabel') : t('marketplace.mcpHeadersLabel')}
                    </span>
                    {editingServer?.hasEnvSecret && !clearEnvSecret && (
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: 'rgba(16, 185, 129, 0.14)', color: 'rgb(16, 185, 129)' }}
                        >
                          <Lock className="h-2.5 w-2.5" />
                          <span>
                            {t('marketplace.mcpSavedSecrets', {
                              keys: (editingServer.envKeys ?? []).join(', ') || '•',
                            })}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setClearEnvSecret(true)}
                          className="cursor-pointer text-[10px] text-red-500 hover:underline"
                        >
                          {t('marketplace.mcpClearSecrets')}
                        </button>
                      </div>
                    )}
                    {clearEnvSecret && (
                      <span className="text-[10px] text-amber-500">
                        {t('marketplace.mcpSecretsWillClear')}
                      </span>
                    )}
                  </div>

                  {envRows.map((row, idx) => {
                    const revealed = Boolean(revealedKeys[100 + idx]);
                    return (
                      <div key={idx} className="flex items-center gap-2">
                        <UiInput
                          value={row.key}
                          onChange={(e) =>
                            setEnvRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)),
                            )
                          }
                          placeholder={transport === 'stdio' ? 'GITHUB_TOKEN' : 'Authorization'}
                          className="flex-1 font-mono"
                        />
                        <div className="relative flex-1">
                          <UiInput
                            type={revealed ? 'text' : 'password'}
                            value={row.value}
                            onChange={(e) =>
                              setEnvRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)),
                              )
                            }
                            placeholder={
                              editingServer?.hasEnvSecret && !clearEnvSecret
                                ? t('marketplace.mcpSecretKeepPlaceholder')
                                : '••••••••'
                            }
                            className="pr-8 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedKeys((prev) => ({ ...prev, [100 + idx]: !prev[100 + idx] }))
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-[var(--mo-fg-muted)]"
                          >
                            {revealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEnvRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="cursor-pointer rounded-lg p-1.5 text-[var(--mo-fg-muted)] hover:bg-red-500/10 hover:text-red-500"
                          aria-label="Remove row"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setEnvRows((prev) => [...prev, { key: '', value: '', secret: true }])}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <Plus className="h-3 w-3" />
                    <span>{t('marketplace.mcpAddEnvRow')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'paste' && (
          <div className="space-y-3">
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('marketplace.mcpPasteHint')}
            </p>
            <UiTextarea
              rows={7}
              data-testid="mcp-paste-textarea"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={PASTE_EXAMPLE}
              className="font-mono text-[11px]"
            />
            {pasteText.trim() && pasteResult.error && (
              <p className="text-[11px]" style={{ color: 'var(--mo-status-error)' }}>
                {pasteResult.error}
              </p>
            )}
            {pasteResult.entries.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('marketplace.mcpParsedPreview', { count: pasteResult.entries.length })}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {pasteResult.entries.map((entry) => (
                    <div
                      key={`${entry.name}-${entry.endpointOrCommand}`}
                      className="rounded-xl border p-2.5"
                      style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{entry.name}</span>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {entry.transport}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {entry.endpointOrCommand}
                      </p>
                      {Object.keys(entry.env).length > 0 && (
                        <p className="mt-1 text-[10px]" style={{ color: 'rgb(16, 185, 129)' }}>
                          {t('marketplace.mcpEnvKeysCount', { count: Object.keys(entry.env).length })}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'import' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('marketplace.mcpImportHint')}
              </p>
              <button
                type="button"
                onClick={() => void scanLocalConfigs()}
                className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <RefreshCw className={`h-3 w-3 ${discoverLoading ? 'animate-spin' : ''}`} />
                <span>{t('marketplace.mcpRescan')}</span>
              </button>
            </div>

            {discoverLoading ? (
              <div className="py-8 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('marketplace.mcpScanning')}
              </div>
            ) : discovered.length === 0 ? (
              <div
                className="rounded-2xl border p-5 text-center text-[11px]"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                {t('marketplace.mcpImportEmpty')}
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {discovered.map((item) => {
                  const key = `${item.source}::${item.name}`;
                  const checked = selectedImportKeys.has(key);
                  return (
                    <label
                      key={key}
                      className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: checked ? 'var(--mo-fg-primary)' : 'var(--mo-border-default)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={item.alreadyImported}
                        onChange={(e) => {
                          setSelectedImportKeys((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(key);
                            else next.delete(key);
                            return next;
                          });
                        }}
                        className="mt-1 h-3.5 w-3.5 accent-current"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Server className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          <span className="truncate font-semibold">{item.name}</span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {item.sourceLabel}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                            style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-muted)' }}
                          >
                            {item.transport}
                          </span>
                          {item.alreadyImported && (
                            <UiStatusBadge active label={t('marketplace.mcpAlreadyImported')} />
                          )}
                        </div>
                        <p className="mt-1 truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {item.endpointOrCommand}
                        </p>
                        {item.envKeys.length > 0 && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[10px]" style={{ color: 'rgb(16, 185, 129)' }}>
                            <Lock className="h-2.5 w-2.5" />
                            <span>{item.envKeys.join(', ')}</span>
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </UiModal>
  );
}
