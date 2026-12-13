import { useCallback, useEffect, useState } from 'react';
import { Bot, FileUp, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

interface BotProfile {
  id: string;
  name: string;
  rolePrompt: string | null;
  systemInstructions: string | null;
  defaultHarness: string;
  defaultModel: string | null;
  version: number;
  isCloud: boolean;
  updatedAt: number;
}

const HARNESS_OPTIONS = ['pi', 'claude-code', 'codex', 'acp', 'agentscope'];

export function BotsView() {
  const { t } = useI18n();
  const [bots, setBots] = useState<BotProfile[]>([]);
  const [selected, setSelected] = useState<BotProfile | null>(null);
  const [name, setName] = useState('');
  const [rolePrompt, setRolePrompt] = useState('');
  const [systemInstructions, setSystemInstructions] = useState('');
  const [defaultHarness, setDefaultHarness] = useState('pi');
  const [defaultModel, setDefaultModel] = useState('');
  const [importMd, setImportMd] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiRequest<BotProfile[]>('/api/v1/bots');
      setBots(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load companion profiles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectBot = (bot: BotProfile) => {
    setSelected(bot);
    setName(bot.name);
    setRolePrompt(bot.rolePrompt ?? '');
    setSystemInstructions(bot.systemInstructions ?? '');
    setDefaultHarness(bot.defaultHarness || 'pi');
    setDefaultModel(bot.defaultModel ?? '');
  };

  const resetForm = () => {
    setSelected(null);
    setName('');
    setRolePrompt('');
    setSystemInstructions('');
    setDefaultHarness('pi');
    setDefaultModel('');
  };

  const handleSave = async () => {
    if (!name.trim()) return;
    const payload = {
      name: name.trim(),
      rolePrompt: rolePrompt.trim() || null,
      systemInstructions: systemInstructions.trim() || null,
      defaultHarness,
      defaultModel: defaultModel.trim() || null,
      isCloud: false,
    };
    if (selected) {
      const updated = await apiRequest<BotProfile>(`/api/v1/bots/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      selectBot(updated);
    } else {
      const created = await apiRequest<BotProfile>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      selectBot(created);
    }
    await refresh();
  };

  const handleDelete = async (id: string) => {
    await apiRequest<void>(`/api/v1/bots/${id}`, { method: 'DELETE' });
    if (selected?.id === id) {
      resetForm();
    }
    await refresh();
  };

  const handleImportMarkdown = async () => {
    if (!importMd.trim()) return;
    const created = await apiRequest<BotProfile>('/api/v1/bots/import', {
      method: 'POST',
      body: JSON.stringify({ markdown: importMd }),
    });
    setImportMd('');
    setShowImport(false);
    selectBot(created);
    await refresh();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('view.bots.title')}</h2>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            Configure role prompts, system instructions, default harness/model bindings, and Markdown import
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowImport((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <FileUp className="h-3.5 w-3.5" />
            Import Markdown
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-400">
          {error}
        </div>
      )}

      {showImport && (
        <div
          className="rounded-xl border p-4 space-y-3"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <div className="text-xs font-semibold">Import Bot Profile from Markdown Frontmatter</div>
          <textarea
            rows={5}
            value={importMd}
            onChange={(e) => setImportMd(e.target.value)}
            placeholder={'---\nname: Release Guardian\nharness: claude-code\nmodel: claude-sonnet-4-6\n---\nEnforce changelog and test checks.'}
            className="w-full rounded-lg border p-2.5 font-mono text-xs"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <button
            type="button"
            onClick={() => void handleImportMarkdown()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            Import Companion
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section
          className="rounded-xl border p-4 lg:col-span-5"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Bot className="h-4 w-4" />
              Companions ({bots.length})
            </h3>
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <Plus className="h-3 w-3" />
              New
            </button>
          </div>
          <div className="space-y-2">
            {bots.length === 0 ? (
              <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                No companion profiles yet. Create one on the right.
              </div>
            ) : (
              bots.map((bot) => {
                const active = selected?.id === bot.id;
                return (
                  <div
                    key={bot.id}
                    className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs"
                    style={{
                      backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                      borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => selectBot(bot)}
                      className="flex-1 cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2 font-medium">
                        <span>{bot.name}</span>
                        <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">
                          v{bot.version}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {bot.defaultHarness}
                        {bot.defaultModel ? ` · ${bot.defaultModel}` : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(bot.id)}
                      className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-500/10"
                      aria-label={`Delete ${bot.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section
          className="rounded-xl border p-5 space-y-3 lg:col-span-7"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              {selected ? `Edit ${selected.name} (v${selected.version})` : 'Create New Companion'}
            </h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Companion Name"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <select
              value={defaultHarness}
              onChange={(e) => setDefaultHarness(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              {HARNESS_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            <input
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              placeholder="Default Model (e.g. claude-sonnet-4-6)"
              className="rounded-lg border px-3 py-1.5 text-xs sm:col-span-2"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              value={rolePrompt}
              onChange={(e) => setRolePrompt(e.target.value)}
              placeholder="Role Summary"
              className="rounded-lg border px-3 py-1.5 text-xs sm:col-span-2"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <textarea
              rows={6}
              value={systemInstructions}
              onChange={(e) => setSystemInstructions(e.target.value)}
              placeholder="System Instructions..."
              className="rounded-lg border p-3 text-xs sm:col-span-2"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
          </div>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <Save className="h-3.5 w-3.5" />
            {selected ? 'Save New Version' : 'Create Companion'}
          </button>
        </section>
      </div>
    </div>
  );
}
