import { useEffect, useState } from 'react';
import { Check, Copy, Pin, Plus, Save, Upload } from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import type {
  MemoryEntry,
  MemoryIndexSnapshot,
} from '../../lib/localMemoryStore';
import {
  UiInput,
  UiModal,
  UiSelect,
  UiTextarea,
} from '../../components/ui';

export interface MemoryEditorDraft {
  id?: string;
  scope: 'user' | 'companion' | 'project' | 'session';
  scopeId: string;
  category: string;
  title: string;
  content: string;
  tagsText: string;
  importance: number;
  pinned: boolean;
  expectedUpdatedAt?: number;
}

interface MemoryEditorModalProps {
  open: boolean;
  isZh: boolean;
  editingEntry: MemoryEntry | null;
  conflictEntry: MemoryEntry | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (draft: MemoryEditorDraft, forceOverwrite?: boolean) => Promise<void>;
  onAcceptLatestConflict: (latest: MemoryEntry) => void;
}

export function MemoryEditorModal({
  open,
  isZh,
  editingEntry,
  conflictEntry,
  saving,
  onClose,
  onSubmit,
  onAcceptLatestConflict,
}: MemoryEditorModalProps) {
  const [scope, setScope] = useState<'user' | 'companion' | 'project' | 'session'>('project');
  const [scopeId, setScopeId] = useState('');
  const [category, setCategory] = useState('general');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [importance, setImportance] = useState(7);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingEntry) {
      const normalizedScope =
        editingEntry.scope === 'user' ||
        editingEntry.scope === 'companion' ||
        editingEntry.scope === 'project' ||
        editingEntry.scope === 'session'
          ? editingEntry.scope
          : 'project';
      setScope(normalizedScope);
      setScopeId(editingEntry.scopeId ?? '');
      setCategory(editingEntry.category || 'general');
      setTitle(editingEntry.title);
      setContent(editingEntry.content);
      setTagsText((editingEntry.tags ?? []).join(', '));
      setImportance(editingEntry.importance ?? 6);
      setPinned(Boolean(editingEntry.pinned));
    } else {
      setScope('project');
      setScopeId('');
      setCategory('general');
      setTitle('');
      setContent('');
      setTagsText('');
      setImportance(7);
      setPinned(false);
    }
  }, [open, editingEntry]);

  const scopeLabel = (s: string) => {
    if (!isZh) return s;
    if (s === 'user') return '用户偏好';
    if (s === 'companion') return '伙伴记忆';
    if (s === 'project') return '项目规范';
    if (s === 'session') return '会话摘要';
    return s;
  };

  const categoryOptions = [
    { value: 'general', label: isZh ? '通用记忆' : 'General' },
    { value: 'preference', label: isZh ? '交互偏好' : 'Preference' },
    { value: 'project_rule', label: isZh ? '项目规范' : 'Project Rule' },
    { value: 'user_profile', label: isZh ? '用户画像' : 'User Profile' },
    { value: 'reference', label: isZh ? '外部资料' : 'Reference' },
  ];

  const handleSave = async (forceOverwrite = false) => {
    if (!title.trim() || !content.trim()) return;
    await onSubmit(
      {
        id: editingEntry?.id,
        scope,
        scopeId: scopeId.trim(),
        category,
        title: title.trim(),
        content: content.trim(),
        tagsText,
        importance,
        pinned,
        expectedUpdatedAt: forceOverwrite ? undefined : editingEntry?.updatedAt,
      },
      forceOverwrite,
    );
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={
        editingEntry
          ? isZh
            ? '编辑长期记忆'
            : 'Edit Memory Entry'
          : isZh
            ? '添加持久记忆'
            : 'Add Memory Entry'
      }
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          {conflictEntry ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Save className="h-3.5 w-3.5" />
              <span>{isZh ? '强制覆盖保存' : 'Force Overwrite'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={saving || !title.trim() || !content.trim()}
              onClick={() => void handleSave(false)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {editingEntry ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>
                {editingEntry
                  ? isZh
                    ? '保存修改'
                    : 'Save Changes'
                  : isZh
                    ? '保存记忆'
                    : 'Save Memory'}
              </span>
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {conflictEntry && (
          <div
            className="rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="font-semibold">
              {isZh ? '检测到并发更新冲突' : 'Concurrent update detected'}
            </div>
            <p className="mt-1 opacity-80">
              {isZh
                ? `该条记忆已被其他任务更新为「${conflictEntry.title}」。你可以载入最新版本或强制覆盖。`
                : `This entry was updated elsewhere ("${conflictEntry.title}"). Reload latest or force overwrite.`}
            </p>
            <button
              type="button"
              onClick={() => onAcceptLatestConflict(conflictEntry)}
              className="mo-hover mt-2 rounded-full border px-3 py-1 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {isZh ? '载入最新版本' : 'Load Latest Version'}
            </button>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '记忆作用域' : 'Scope'}
            </span>
            <UiSelect
              variant="field"
              ariaLabel="Memory Scope"
              value={scope}
              onChange={(next) => setScope(next as MemoryEditorDraft['scope'])}
              options={[
                { value: 'user', label: scopeLabel('user') },
                { value: 'companion', label: scopeLabel('companion') },
                { value: 'project', label: scopeLabel('project') },
                { value: 'session', label: scopeLabel('session') },
              ]}
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '记忆分类' : 'Category'}
            </span>
            <UiSelect
              variant="field"
              ariaLabel="Memory Category"
              value={category}
              onChange={setCategory}
              options={categoryOptions}
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '关联标识（可选）' : 'Scope ID (optional)'}
            </span>
            <UiInput
              value={scopeId}
              onChange={(e) => setScopeId(e.target.value)}
              placeholder="mateone"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '标签（逗号分隔）' : 'Tags (comma-separated)'}
            </span>
            <UiInput
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="rust, sqlite, architecture"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {isZh ? '记忆标题' : 'Title'}
          </span>
          <UiInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isZh ? '例如：SQLite FTS5 检索规范' : 'Memory title'}
          />
        </label>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {isZh ? '记忆内容' : 'Content'}
          </span>
          <UiTextarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              isZh
                ? '写下需要长期记住的规则、偏好或关键事实...'
                : 'Rules, preferences, or enduring project context...'
            }
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-3">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? `优先级权重：${importance} / 10` : `Importance: ${importance} / 10`}
            </span>
            <input
              type="range"
              min={1}
              max={10}
              value={importance}
              onChange={(e) => setImportance(Number(e.target.value))}
              className="w-36"
            />
          </label>
          <button
            type="button"
            onClick={() => setPinned((p) => !p)}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium"
            style={{
              backgroundColor: pinned ? 'var(--mo-pill-bg)' : 'transparent',
              borderColor: 'var(--mo-border-default)',
              color: pinned ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
            }}
          >
            <Pin className="h-3 w-3" />
            <span>{pinned ? (isZh ? '已置顶' : 'Pinned') : isZh ? '置顶记忆' : 'Pin entry'}</span>
          </button>
        </div>
      </div>
    </UiModal>
  );
}

interface MemoryMarkdownModalProps {
  open: boolean;
  isZh: boolean;
  value: string;
  onChange: (next: string) => void;
  onClose: () => void;
  onImport: () => Promise<void>;
}

export function MemoryMarkdownModal({
  open,
  isZh,
  value,
  onChange,
  onClose,
  onImport,
}: MemoryMarkdownModalProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={isZh ? 'Markdown 导入与导出' : 'Markdown Sync'}
      subtitle={
        isZh
          ? '可复制备份或编辑下方 Markdown 后直接导入写入 SQLite 记忆库。'
          : 'Copy exported Markdown or paste formatted entries to import into SQLite memory.'
      }
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? (isZh ? '已复制' : 'Copied') : isZh ? '复制全部' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {isZh ? '关闭' : 'Close'}
          </button>
          <button
            type="button"
            disabled={!value.trim()}
            onClick={() => void onImport()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{isZh ? '从文本导入' : 'Import Markdown'}</span>
          </button>
        </>
      }
    >
      <UiTextarea
        rows={11}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={'## [project] Title\nimportance: 8\n\nBody...'}
        className="font-mono"
      />
    </UiModal>
  );
}

interface MemoryIndexPreviewModalProps {
  open: boolean;
  isZh: boolean;
  snapshot: MemoryIndexSnapshot | null;
  onClose: () => void;
}

export function MemoryIndexPreviewModal({
  open,
  isZh,
  snapshot,
  onClose,
}: MemoryIndexPreviewModalProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!snapshot?.markdown) return;
    if (await copyTextToClipboard(snapshot.markdown)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const pct = snapshot
    ? Math.min(100, Math.round((snapshot.bytes / Math.max(1, snapshot.hardLimitBytes)) * 100))
    : 0;

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={isZh ? 'MEMORY.md 索引快照预览' : 'MEMORY.md Index Snapshot'}
      subtitle={
        isZh
          ? '对话启动时自动注入的紧凑索引摘要（软上限 4 KB / 硬上限 12 KB）。'
          : 'Compact startup prompt index derived from SQLite (4 KB soft / 12 KB hard budget).'
      }
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? (isZh ? '已复制' : 'Copied') : isZh ? '复制索引' : 'Copy Index'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 cursor-pointer items-center rounded-full px-4 text-xs font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {isZh ? '完成' : 'Done'}
          </button>
        </>
      }
    >
      {snapshot && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
              <span>
                {isZh ? `共 ${snapshot.entryCount} 条已索引` : `${snapshot.entryCount} indexed entries`}
              </span>
              <span className="font-mono">
                {snapshot.bytes} / {snapshot.hardLimitBytes} B ({pct}%)
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/15 dark:bg-white/10">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${pct}%`,
                  backgroundColor:
                    snapshot.status === 'exceeded'
                      ? '#ef4444'
                      : snapshot.status === 'warning'
                        ? '#f59e0b'
                        : 'var(--mo-send-bg)',
                }}
              />
            </div>
          </div>
          <pre
            className="max-h-80 overflow-auto rounded-xl border p-3.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {snapshot.markdown}
          </pre>
        </div>
      )}
    </UiModal>
  );
}
