import { useCallback, useEffect, useState } from 'react';
import { FolderSync, Plus, Search, Trash2 } from 'lucide-react';
import { UiInput, UiSelect } from '../../components/ui';
import {
  collabHubApi,
  type CompanionFolderSyncResult,
  type CompanionMemoryCategory,
  type CompanionMemoryItem,
} from '../../lib/collabHubApi';

const CATEGORIES: Array<{ id: CompanionMemoryCategory; labelZh: string; labelEn: string }> = [
  { id: 'about_user', labelZh: '关于你', labelEn: 'About you' },
  { id: 'preferences', labelZh: '偏好习惯', labelEn: 'Preferences' },
  { id: 'projects', labelZh: '项目背景', labelEn: 'Projects' },
  { id: 'references', labelZh: '参考资料', labelEn: 'References' },
];

export function CompanionMemoryPanel({
  isZh,
  botId,
  botName,
  rolePrompt,
  systemInstructions,
}: {
  isZh: boolean;
  botId?: string;
  botName: string;
  rolePrompt: string;
  systemInstructions: string;
}) {
  const [items, setItems] = useState<CompanionMemoryItem[]>([]);
  const [category, setCategory] = useState<'all' | CompanionMemoryCategory>('all');
  const [query, setQuery] = useState('');
  const [draftCat, setDraftCat] = useState<CompanionMemoryCategory>('preferences');
  const [draftText, setDraftText] = useState('');
  const [syncResult, setSyncResult] = useState<CompanionFolderSyncResult | null>(null);
  const [busy, setBusy] = useState(false);

  const loadMemories = useCallback(async () => {
    if (!botId) return;
    try {
      const list = await collabHubApi.listCompanionMemories(
        botId,
        category === 'all' ? undefined : category,
        query || undefined,
      );
      setItems(Array.isArray(list) ? list : []);
    } catch {
      setItems([]);
    }
  }, [botId, category, query]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  if (!botId) {
    return (
      <div
        className="rounded-xl border px-3 py-2 text-[11px]"
        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
      >
        {isZh
          ? '创建伙伴保存后，可在此管理专属 4 类隔离记忆与 SOUL.md 本地配置目录。'
          : 'Save the companion first to manage its 4-category isolated memory and SOUL.md workspace folder.'}
      </div>
    );
  }

  const handleAdd = async () => {
    if (!draftText.trim()) return;
    setBusy(true);
    try {
      await collabHubApi.upsertCompanionMemory(botId, { category: draftCat, content: draftText.trim() });
      setDraftText('');
      await loadMemories();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    await collabHubApi.deleteCompanionMemory(botId, id);
    await loadMemories();
  };

  const handleSyncFolder = async () => {
    setBusy(true);
    try {
      const res = await collabHubApi.syncCompanionFolder(botId, {
        botName: botName || 'Companion',
        rolePrompt,
        systemInstructions,
      });
      setSyncResult(res);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="space-y-2.5 rounded-xl border p-3"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {isZh ? '伙伴独立隔离记忆 & 本地工作目录' : 'Isolated Companion Memory & SOUL.md Folder'}
          </div>
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh
              ? '按「关于你 / 偏好习惯 / 项目背景 / 参考资料」隔离存储，并可一键落盘为 SOUL.md / USER.md。'
              : 'Isolated from global memory across 4 categories and synced to SOUL.md / USER.md.'}
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSyncFolder()}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-medium"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
        >
          <FolderSync className="h-3 w-3" />
          <span>{isZh ? '同步 SOUL.md 目录' : 'Sync SOUL.md Folder'}</span>
        </button>
      </div>

      {syncResult && (
        <div
          className="rounded-lg border px-2.5 py-1.5 font-mono text-[10px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <div>{syncResult.folderPath}</div>
          <div className="opacity-75">{syncResult.files.join(' · ')}</div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCategory('all')}
          className="cursor-pointer rounded-full border px-2.5 py-0.5 text-[10px]"
          style={{
            backgroundColor: category === 'all' ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
            color: category === 'all' ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {isZh ? '全部' : 'All'}
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c.id)}
            className="cursor-pointer rounded-full border px-2.5 py-0.5 text-[10px]"
            style={{
              backgroundColor: category === c.id ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
              color: category === c.id ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            {isZh ? c.labelZh : c.labelEn}
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3 w-3 opacity-50" />
        <UiInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isZh ? '搜索该伙伴的隔离记忆...' : 'Search companion memories...'}
          className="pl-7"
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-[120px_1fr_auto]">
        <UiSelect
          variant="field"
          value={draftCat}
          onChange={(v) => setDraftCat(v as CompanionMemoryCategory)}
          options={CATEGORIES.map((c) => ({ value: c.id, label: isZh ? c.labelZh : c.labelEn }))}
        />
        <UiInput
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleAdd();
            }
          }}
          placeholder={isZh ? '新增该伙伴的专属记忆...' : 'Add an isolated memory item...'}
        />
        <button
          type="button"
          disabled={!draftText.trim() || busy}
          onClick={() => void handleAdd()}
          className="mo-hover inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-xl border px-3 text-[11px] disabled:opacity-45"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <Plus className="h-3 w-3" />
          <span>{isZh ? '写入' : 'Add'}</span>
        </button>
      </div>

      <div className="max-h-36 space-y-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="py-2 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh ? '暂无该分类的独立记忆' : 'No isolated memories recorded yet.'}
          </div>
        ) : (
          items.map((item) => {
            const catLabel =
              CATEGORIES.find((c) => c.id === item.category)?.[isZh ? 'labelZh' : 'labelEn'] ??
              item.category;
            return (
              <div
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                <div className="min-w-0 flex-1">
                  <span
                    className="mr-1.5 inline-block rounded px-1.5 py-0.5 text-[9px] font-medium"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {catLabel}
                  </span>
                  <span style={{ color: 'var(--mo-fg-primary)' }}>{item.content}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(item.id)}
                  className="shrink-0 cursor-pointer p-0.5 text-red-500 opacity-75 hover:opacity-100"
                  aria-label="Delete memory"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
