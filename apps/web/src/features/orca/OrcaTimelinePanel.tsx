import { useState } from 'react';
import {
  Check,
  Copy,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { UiInput, UiStatusBadge } from '../../components/ui';
import type { OrcaMessage } from './orcaTypes';

export interface OrcaTimelinePanelProps {
  messages: OrcaMessage[];
  lastSynthesis?: string | null;
  isZh: boolean;
  onPostMessage: (kind: 'question' | 'gate' | 'system', content: string) => Promise<void>;
  onResolveGate: (messageId: string, approved: boolean) => Promise<void>;
  onCopySynthesis?: (text: string) => void;
}

export function OrcaTimelinePanel({
  messages,
  lastSynthesis,
  isZh,
  onPostMessage,
  onResolveGate,
  onCopySynthesis,
}: OrcaTimelinePanelProps) {
  const [noteText, setNoteText] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedSyn, setCopiedSyn] = useState(false);

  const sendMsg = async (kind: 'question' | 'gate' | 'system') => {
    const content = noteText.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      await onPostMessage(kind, content);
      setNoteText('');
    } finally {
      setSending(false);
    }
  };

  const kindLabel = (kind: OrcaMessage['kind']) => {
    switch (kind) {
      case 'plan':
        return isZh ? '主控拆解' : 'Lead Plan';
      case 'dispatch':
        return isZh ? '任务分派' : 'Dispatch';
      case 'report':
        return isZh ? '成员汇报' : 'Report';
      case 'question':
        return isZh ? '协作提问' : 'Question';
      case 'gate':
        return isZh ? '审批闸门' : 'Approval Gate';
      case 'synthesis':
        return isZh ? '总控汇总' : 'Lead Synthesis';
      default:
        return isZh ? '系统事件' : 'System';
    }
  };

  return (
    <div className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
      {lastSynthesis && (
        <div
          data-testid="orca-synthesis-card"
          className="space-y-2 rounded-2xl border p-3.5"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-composer-border-focus)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2" style={{ borderColor: 'var(--mo-border-default)' }}>
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Sparkles className="h-3.5 w-3.5" />
              <span>{isZh ? '主控团队交付汇总（Lead Synthesis）' : 'Lead Team Synthesis'}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                onCopySynthesis?.(lastSynthesis);
                setCopiedSyn(true);
                setTimeout(() => setCopiedSyn(false), 1500);
              }}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {copiedSyn ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedSyn ? (isZh ? '已复制' : 'Copied') : isZh ? '复制汇报' : 'Copy'}</span>
            </button>
          </div>
          <RichAnswerCard content={lastSynthesis} />
        </div>
      )}

      <div
        className="space-y-2.5 rounded-2xl border p-3.5"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <MessageSquare className="h-3.5 w-3.5" />
            <span>
              {isZh
                ? `团队协同时间线与审批闸门 (${messages.length})`
                : `Team Timeline & Human Gates (${messages.length})`}
            </span>
          </div>
        </div>

        {messages.length > 0 ? (
          <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
            {[...messages].reverse().slice(0, 20).map((m) => (
              <div
                key={m.id}
                className="rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor:
                    m.kind === 'gate' && m.gateStatus === 'pending'
                      ? 'var(--mo-composer-border-focus)'
                      : 'var(--mo-border-default)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {m.senderName}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {kindLabel(m.kind)}
                    </span>
                    {m.gateStatus && (
                      <UiStatusBadge
                        active={m.gateStatus === 'approved'}
                        label={
                          m.gateStatus === 'pending'
                            ? isZh
                              ? '待审批'
                              : 'Pending'
                            : m.gateStatus === 'approved'
                              ? isZh
                                ? '已放行'
                                : 'Approved'
                              : isZh
                                ? '已驳回'
                                : 'Rejected'
                        }
                      />
                    )}
                  </div>
                  <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {new Date(m.createdAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {m.content}
                </p>

                {m.kind === 'gate' && m.gateStatus === 'pending' && (
                  <div className="mt-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      data-testid={`orca-gate-reject-${m.id}`}
                      onClick={() => void onResolveGate(m.id, false)}
                      className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      <X className="h-3 w-3" />
                      <span>{isZh ? '驳回' : 'Reject'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`orca-gate-approve-${m.id}`}
                      onClick={() => void onResolveGate(m.id, true)}
                      className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <ShieldCheck className="h-3 w-3" />
                      <span>{isZh ? '批准放行' : 'Approve Gate'}</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh
              ? '尚无团队协作记录。在上方执行自动拆解任务或发送消息/审批闸门即可实时记录。'
              : 'No team timeline entries yet. Dispatch a mission or post a gate/note below.'}
          </p>
        )}

        <div className="flex flex-wrap gap-1.5 pt-1">
          <UiInput
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && noteText.trim()) {
                e.preventDefault();
                void sendMsg('system');
              }
            }}
            placeholder={
              isZh
                ? '向团队板发布协调说明，或发起人工审批闸门（Gate）...'
                : 'Post a team note or raise a human approval gate...'
            }
            className="h-8 min-w-[200px] flex-1"
          />
          <button
            type="button"
            data-testid="orca-post-note-btn"
            disabled={sending || !noteText.trim()}
            onClick={() => void sendMsg('system')}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px] font-medium disabled:opacity-45"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <span>{isZh ? '发布说明' : 'Post Note'}</span>
          </button>
          <button
            type="button"
            data-testid="orca-post-gate-btn"
            disabled={sending || !noteText.trim()}
            onClick={() => void sendMsg('gate')}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <ShieldAlert className="h-3 w-3" />
            <span>{isZh ? '发起审批闸门' : 'Raise Gate'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
