import { useEffect, useState } from 'react';
import { Check, Copy, Pin, Plus, Save, Upload } from 'lucide-react';
import { useI18n } from '../../i18n';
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
  scope: 'organization' | 'user' | 'companion' | 'project' | 'session';
  scopeId: string;
  category: string;
  entityType?: string;
  entityRef?: string;
  title: string;
  content: string;
  tagsText: string;
  importance: number;
  pinned: boolean;
  expectedUpdatedAt?: number;
}

interface MemoryEditorModalProps {
  open: boolean;
  isZh?: boolean;
  editingEntry: MemoryEntry | null;
  conflictEntry: MemoryEntry | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (draft: MemoryEditorDraft, forceOverwrite?: boolean) => Promise<void>;
  onAcceptLatestConflict: (latest: MemoryEntry) => void;
}

export function MemoryEditorModal({
  open,
  editingEntry,
  conflictEntry,
  saving,
  onClose,
  onSubmit,
  onAcceptLatestConflict,
}: MemoryEditorModalProps) {
  const { t } = useI18n();
  const [scope, setScope] = useState<'organization' | 'user' | 'companion' | 'project' | 'session'>('project');
  const [scopeId, setScopeId] = useState('');
  const [category, setCategory] = useState('general');
  const [entityType, setEntityType] = useState('note');
  const [entityRef, setEntityRef] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [importance, setImportance] = useState(7);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingEntry) {
      const normalizedScope =
        editingEntry.scope === 'organization' ||
        editingEntry.scope === 'user' ||
        editingEntry.scope === 'companion' ||
        editingEntry.scope === 'project' ||
        editingEntry.scope === 'session'
          ? editingEntry.scope
          : 'project';
      setScope(normalizedScope);
      setScopeId(editingEntry.scopeId ?? '');
      setCategory(editingEntry.category || 'general');
      setEntityType(editingEntry.entityType || 'note');
      setEntityRef(editingEntry.entityRef ?? '');
      setTitle(editingEntry.title);
      setContent(editingEntry.content);
      setTagsText((editingEntry.tags ?? []).join(', '));
      setImportance(editingEntry.importance ?? 6);
      setPinned(Boolean(editingEntry.pinned));
    } else {
      setScope('project');
      setScopeId('');
      setCategory('general');
      setEntityType('note');
      setEntityRef('');
      setTitle('');
      setContent('');
      setTagsText('');
      setImportance(7);
      setPinned(false);
    }
  }, [open, editingEntry]);

  const scopeLabel = (s: string) =>
    ['organization', 'user', 'companion', 'project', 'session'].includes(s) ? t(`memory.scope.${s}`) : s;

  const categoryOptions = [
    { value: 'general', label: t('memory.cat.general') },
    { value: 'preference', label: t('memory.cat.preference') },
    { value: 'project_rule', label: t('memory.cat.project_rule') },
    { value: 'user_profile', label: t('memory.cat.user_profile') },
    { value: 'reference', label: t('memory.cat.reference') },
  ];

  const handleSave = async (forceOverwrite = false) => {
    if (!title.trim() || !content.trim()) return;
    await onSubmit(
      {
        id: editingEntry?.id,
        scope,
        scopeId: scopeId.trim(),
        category,
        entityType,
        entityRef: entityRef.trim() || undefined,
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
          ? t('memory.modal.editTitle')
          : t('memory.modal.addTitle')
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
            {t('memory.cancel')}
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
              <span>{t('memory.modal.forceOverwrite')}</span>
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
                  ? t('memory.modal.saveChanges')
                  : t('memory.modal.saveMemory')}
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
              {t('memory.modal.conflictTitle')}
            </div>
            <p className="mt-1 opacity-80">
              {t('memory.modal.conflictBody', { title: conflictEntry.title })}
            </p>
            <button
              type="button"
              onClick={() => onAcceptLatestConflict(conflictEntry)}
              className="mo-hover mt-2 rounded-full border px-3 py-1 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {t('memory.modal.loadLatest')}
            </button>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('memory.modal.scopeLabel')}
            </span>
            <UiSelect
              variant="field"
              ariaLabel="Memory Scope"
              value={scope}
              onChange={(next) => setScope(next as MemoryEditorDraft['scope'])}
              options={[
                { value: 'organization', label: scopeLabel('organization') },
                { value: 'user', label: scopeLabel('user') },
                { value: 'companion', label: scopeLabel('companion') },
                { value: 'project', label: scopeLabel('project') },
                { value: 'session', label: scopeLabel('session') },
              ]}
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('memory.modal.categoryLabel')}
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
              知识实体类型
            </span>
            <UiSelect
              variant="field"
              ariaLabel="Entity Type"
              value={entityType}
              onChange={setEntityType}
              options={[
                { value: 'note', label: '通用笔记 (notes/)' },
                { value: 'ssh_host', label: 'SSH 主机档案 (entities/ssh/)' },
                { value: 'database', label: '数据库档案 (entities/db/)' },
                { value: 'repo_module', label: '代码与架构 (entities/repos/)' },
                { value: 'api_service', label: '接口服务 (entities/apis/)' },
                { value: 'runbook', label: '排障 Runbook (playbooks/)' },
                { value: 'incident', label: '故障复盘 (incidents/)' },
              ]}
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              实体引用别名（选填）
            </span>
            <UiInput
              value={entityRef}
              onChange={(e) => setEntityRef(e.target.value)}
              placeholder="ssh:prod-api-01 或 db:mateone-prod"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('memory.modal.scopeIdLabel')}
            </span>
            <UiInput
              value={scopeId}
              onChange={(e) => setScopeId(e.target.value)}
              placeholder="mateone"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('memory.modal.tagsLabel')}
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
            {t('memory.modal.titleLabel')}
          </span>
          <UiInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('memory.modal.titlePlaceholder')}
          />
        </label>

        <label className="block space-y-1">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('memory.modal.contentLabel')}
          </span>
          <UiTextarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t('memory.modal.contentPlaceholder')}
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-3">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('memory.modal.importanceSlider', { val: importance })}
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
            <span>{pinned ? t('memory.modal.pinned') : t('memory.modal.pinEntry')}</span>
          </button>
        </div>
      </div>
    </UiModal>
  );
}

interface MemoryMarkdownModalProps {
  open: boolean;
  isZh?: boolean;
  value: string;
  onChange: (next: string) => void;
  onClose: () => void;
  onImport: () => Promise<void>;
}

export function MemoryMarkdownModal({
  open,
  value,
  onChange,
  onClose,
  onImport,
}: MemoryMarkdownModalProps) {
  const { t } = useI18n();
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
      title={t('memory.md.title')}
      subtitle={t('memory.md.subtitle')}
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
            <span>{copied ? t('memory.md.copied') : t('memory.md.copyAll')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('memory.md.close')}
          </button>
          <button
            type="button"
            disabled={!value.trim()}
            onClick={() => void onImport()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{t('memory.md.importBtn')}</span>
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
  isZh?: boolean;
  snapshot: MemoryIndexSnapshot | null;
  onClose: () => void;
}

export function MemoryIndexPreviewModal({
  open,
  snapshot,
  onClose,
}: MemoryIndexPreviewModalProps) {
  const { t } = useI18n();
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
      title={t('memory.idx.title')}
      subtitle={t('memory.idx.subtitle')}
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
            <span>{copied ? t('memory.md.copied') : t('memory.idx.copyIndex')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 cursor-pointer items-center rounded-full px-4 text-xs font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {t('memory.idx.done')}
          </button>
        </>
      }
    >
      {snapshot && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
              <span>
                {t('memory.idx.count', { count: snapshot.entryCount })}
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
