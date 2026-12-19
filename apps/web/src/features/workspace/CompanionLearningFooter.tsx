import { useEffect, useState } from 'react';
import { Brain, Check, Plus, RotateCcw, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { collabHubApi, type CompanionMemoryCategory } from '../../lib/collabHubApi';
import {
  addLearningReceipt,
  extractLearningCandidate,
  listLearningReceipts,
  removeLearningReceipt,
  type CompanionLearningReceipt,
} from '../bots/companionUxStore';

const CATEGORIES: CompanionMemoryCategory[] = ['preferences', 'projects', 'about_user', 'references'];

export function CompanionLearningFooter({
  botId,
  botName,
  messageId,
  messageText,
  memoryEnabled = true,
}: {
  botId: string;
  botName: string;
  messageId: string;
  messageText: string;
  memoryEnabled?: boolean;
}) {
  const { t } = useI18n();
  const [receipts, setReceipts] = useState<CompanionLearningReceipt[]>(() =>
    listLearningReceipts(botId).filter((r) => r.messageId === messageId),
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftCategory, setDraftCategory] = useState<CompanionMemoryCategory>('preferences');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setReceipts(listLearningReceipts(botId).filter((r) => r.messageId === messageId));
  }, [botId, messageId]);

  const openEditor = () => {
    setDraftText(extractLearningCandidate(messageText));
    setDraftCategory('preferences');
    setEditorOpen(true);
  };

  const handleSave = async () => {
    const content = draftText.trim();
    if (!content) return;
    setBusy(true);
    try {
      let memoryId = `local_mem_${Date.now()}`;
      try {
        const saved = await collabHubApi.upsertCompanionMemory(botId, {
          category: draftCategory,
          content,
        });
        if (saved?.id) memoryId = saved.id;
      } catch {
        // Keep local learning receipt even if backend memory endpoint is offline.
      }
      const receipt: CompanionLearningReceipt = {
        id: `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        botId,
        messageId,
        memoryId,
        category: draftCategory,
        summary: content.length > 48 ? `${content.slice(0, 48).trimEnd()}...` : content,
        content,
        createdAtMs: Date.now(),
      };
      const updated = addLearningReceipt(receipt);
      setReceipts(updated.filter((r) => r.messageId === messageId));
      setEditorOpen(false);
      setDraftText('');
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async (receipt: CompanionLearningReceipt) => {
    setBusy(true);
    try {
      if (!receipt.memoryId.startsWith('local_mem_')) {
        await collabHubApi.deleteCompanionMemory(botId, receipt.memoryId).catch(() => {});
      }
      const updated = removeLearningReceipt(botId, receipt.id);
      setReceipts(updated.filter((r) => r.messageId === messageId));
      if (expandedId === receipt.id) setExpandedId(null);
    } finally {
      setBusy(false);
    }
  };

  if (!memoryEnabled && receipts.length === 0) return null;

  return (
    <div className="mt-1.5 flex flex-col items-start gap-1.5 text-[11px]">
      {receipts.map((receipt) => {
        const isOpen = expandedId === receipt.id;
        return (
          <div
            key={receipt.id}
            data-testid="companion-learning-receipt"
            className="w-full max-w-xl rounded-xl border px-2.5 py-1.5"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : receipt.id)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
              >
                <Brain className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                <span className="truncate">
                  {t('companionUx.learning.remembered', { name: botName, summary: receipt.summary })}
                </span>
              </button>
              <button
                type="button"
                data-testid="companion-learning-undo-btn"
                disabled={busy}
                onClick={() => void handleUndo(receipt)}
                className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] disabled:opacity-50"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                <RotateCcw className="h-2.5 w-2.5" />
                <span>{t('companionUx.learning.undoBtn')}</span>
              </button>
            </div>
            {isOpen && (
              <div
                className="mt-1.5 border-t pt-1.5 text-[11px] leading-relaxed"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                <span
                  className="mr-1.5 rounded-full px-1.5 py-px text-[9px] font-medium"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                >
                  {t(`companionUx.learning.cat.${receipt.category}`)}
                </span>
                <span>{receipt.content}</span>
              </div>
            )}
          </div>
        );
      })}

      {memoryEnabled && !editorOpen && (
        <button
          type="button"
          data-testid="companion-remember-btn"
          onClick={openEditor}
          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[10px] transition-opacity"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          <Plus className="h-2.5 w-2.5" />
          <Brain className="h-2.5 w-2.5" />
          <span>{t('companionUx.learning.rememberBtn')}</span>
        </button>
      )}

      {editorOpen && (
        <div
          className="w-full max-w-xl space-y-2 rounded-xl border p-2.5"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-accent-primary)',
          }}
        >
          <div className="flex flex-wrap items-center gap-1">
            {CATEGORIES.map((cat) => {
              const active = draftCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setDraftCategory(cat)}
                  className="cursor-pointer rounded-full border px-2 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
                    color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                  }}
                >
                  {t(`companionUx.learning.cat.${cat}`)}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              data-testid="companion-remember-input"
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSave();
                } else if (e.key === 'Escape') {
                  setEditorOpen(false);
                }
              }}
              placeholder={t('companionUx.learning.placeholder')}
              className="h-7 min-w-0 flex-1 rounded-lg border px-2.5 text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <button
              type="button"
              data-testid="companion-remember-save-btn"
              disabled={busy || !draftText.trim()}
              onClick={() => void handleSave()}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Check className="h-3 w-3" />
              <span>{t('companionUx.learning.saveBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ color: 'var(--mo-fg-muted)' }}
              aria-label={t('common.cancel')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
