import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  createArtifactComment,
  deleteArtifactComment,
  replyArtifactComment,
  setArtifactCommentResolved,
  type CommentAnchor,
  type CommentThreadView,
} from './artifactsApi';

export function ArtifactCommentsPanel({
  artifactId,
  viewedVersion,
  threads,
  onReload,
  onSelectVersion,
  onFocus3dAnchor,
  onSendToAgent,
}: {
  artifactId: string;
  viewedVersion: number;
  threads: CommentThreadView[];
  onReload: () => void;
  onSelectVersion: (v: number) => void;
  onFocus3dAnchor?: (anchor: Extract<CommentAnchor, { type: 'spatial3d' }>) => void;
  onSendToAgent?: (threads: CommentThreadView[]) => void;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [newBody, setNewBody] = useState('');
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [showOtherVersions, setShowOtherVersions] = useState(false);
  const [busy, setBusy] = useState(false);

  const { hereThreads, otherThreads } = useMemo(() => {
    const matchStatus = (th: CommentThreadView) =>
      filter === 'all' ? true : filter === 'resolved' ? th.resolved : !th.resolved;
    const here: CommentThreadView[] = [];
    const other: CommentThreadView[] = [];
    for (const th of threads) {
      if (!matchStatus(th)) continue;
      if (th.here) here.push(th);
      else other.push(th);
    }
    return { hereThreads: here, otherThreads: other };
  }, [threads, filter]);

  const handleCreate = async () => {
    const body = newBody.trim();
    if (!body) return;
    setBusy(true);
    try {
      await createArtifactComment(artifactId, {
        version: viewedVersion,
        body,
        author: 'You',
        authorKind: 'owner',
      });
      setNewBody('');
      onReload();
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (threadId: string) => {
    const body = (replyMap[threadId] || '').trim();
    if (!body) return;
    setBusy(true);
    try {
      await replyArtifactComment(artifactId, threadId, {
        body,
        author: 'You',
        authorKind: 'owner',
      });
      setReplyMap((prev) => ({ ...prev, [threadId]: '' }));
      onReload();
    } finally {
      setBusy(false);
    }
  };

  const renderThread = (th: CommentThreadView) => {
    const anchor3d = th.anchor?.type === 'spatial3d' ? th.anchor : null;
    return (
      <div
        key={th.id}
        className="space-y-2 rounded-xl border p-2.5 text-xs"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: th.resolved
            ? 'color-mix(in srgb, var(--mo-diff-badge-add-fg) 30%, transparent)'
            : 'var(--mo-border-default)',
          opacity: th.resolved ? 0.78 : 1,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="rounded px-1.5 py-0.5 font-mono text-[10px]"
              style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-muted)' }}
            >
              v{th.version}
            </span>
            {anchor3d && (
              <button
                type="button"
                onClick={() => onFocus3dAnchor?.(anchor3d)}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--mo-accent-primary) 12%, transparent)',
                  color: 'var(--mo-accent-primary)',
                }}
              >
                <Crosshair className="h-2.5 w-2.5" />
                <span>{anchor3d.meshName || '3D Pin'}</span>
              </button>
            )}
            {!th.here && (
              <button
                type="button"
                onClick={() => onSelectVersion(th.homeVersion)}
                className="cursor-pointer text-[10px] hover:underline"
                style={{ color: 'var(--mo-warning-icon)' }}
              >
                {t('artifacts.studio.openVersion', { v: th.homeVersion })}
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() =>
                void setArtifactCommentResolved(artifactId, th.id, !th.resolved).then(onReload)
              }
              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md"
              style={{ color: th.resolved ? 'var(--mo-diff-badge-add-fg)' : 'var(--mo-fg-muted)' }}
              title={th.resolved ? t('artifacts.studio.reopen') : t('artifacts.studio.resolve')}
            >
              {th.resolved ? <RotateCcw className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={() => void deleteArtifactComment(artifactId, th.id).then(onReload)}
              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-colors hover:text-red-600 dark:hover:text-red-400"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('common.delete')}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {th.comments.map((m) => (
            <div key={m.id} className="leading-relaxed">
              <span
                className="mr-1.5 font-semibold"
                style={{ color: m.authorKind === 'agent' ? 'var(--mo-accent-primary)' : 'var(--mo-fg-primary)' }}
              >
                {m.author}
              </span>
              <span style={{ color: 'var(--mo-fg-primary)' }}>{m.body}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1.5 pt-1">
          <input
            value={replyMap[th.id] || ''}
            onChange={(e) => setReplyMap((prev) => ({ ...prev, [th.id]: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleReply(th.id);
              }
            }}
            placeholder={t('artifacts.studio.replyPlaceholder')}
            className="flex-1 rounded-lg border px-2 py-1 text-[11px] outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <button
            type="button"
            disabled={busy || !(replyMap[th.id] || '').trim()}
            onClick={() => void handleReply(th.id)}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg disabled:opacity-40"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Send className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center gap-1">
          {(['open', 'resolved', 'all'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium"
              style={{
                backgroundColor: filter === f ? 'var(--mo-bg-elevated)' : 'transparent',
                color: filter === f ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              {t(`artifacts.studio.filter_${f}`)}
            </button>
          ))}
        </div>
        {onSendToAgent && threads.some((th) => !th.resolved) && (
          <button
            type="button"
            onClick={() => onSendToAgent(threads.filter((th) => !th.resolved))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--mo-accent-primary) 12%, transparent)',
              color: 'var(--mo-accent-primary)',
            }}
          >
            <Sparkles className="h-3 w-3" />
            <span>{t('artifacts.studio.sendCommentsToAgent')}</span>
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {hereThreads.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            <MessageSquare className="mb-1.5 h-5 w-5 opacity-40" />
            <span>{t('artifacts.studio.noComments')}</span>
          </div>
        ) : (
          hereThreads.map(renderThread)
        )}

        {otherThreads.length > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setShowOtherVersions((v) => !v)}
              className="flex w-full cursor-pointer items-center gap-1 text-[11px] font-medium"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              {showOtherVersions ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <span>{t('artifacts.studio.otherVersions', { count: otherThreads.length })}</span>
            </button>
            {showOtherVersions && (
              <div className="mt-2 space-y-2">{otherThreads.map(renderThread)}</div>
            )}
          </div>
        )}
      </div>

      <div
        className="flex items-center gap-2 border-t p-2.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <input
          value={newBody}
          onChange={(e) => setNewBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleCreate();
            }
          }}
          placeholder={t('artifacts.studio.newCommentPlaceholder', { v: viewedVersion })}
          className="flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        />
        <button
          type="button"
          disabled={busy || !newBody.trim()}
          onClick={() => void handleCreate()}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-3 text-xs font-semibold disabled:opacity-40"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          <Send className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
