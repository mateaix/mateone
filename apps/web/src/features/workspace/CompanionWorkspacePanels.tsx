import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  FileOutput,
  KeyRound,
  Lock,
  MessageSquarePlus,
  Plus,
  Quote,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { UiInput, UiSelect } from '../../components/ui';
import {
  collabHubApi,
  type CompanionGlanceState,
  type InputHandoffRequest,
  type SessionThread,
} from '../../lib/collabHubApi';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import { runSingleEnginePrompt } from '../orca/orcaWorkerExecutor';
import type { DiscoveredLocalModel } from './workspaceTypes';

export function SessionThreadSidePanel({
  open,
  isZh,
  sessionId,
  activeThread,
  activeHarness,
  workspaceRoot,
  cliHarnesses,
  cliPrefsMap,
  localModels,
  onThreadChange,
  onOpenSession,
  onClose,
}: {
  open: boolean;
  isZh: boolean;
  sessionId: string | null;
  activeThread: SessionThread | null;
  activeHarness: string;
  workspaceRoot: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  onThreadChange: (next: SessionThread) => void;
  onOpenSession?: (sessionId: string) => void;
  onClose: () => void;
}) {
  const [replyDraft, setReplyDraft] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open || !activeThread || !sessionId) return null;

  const handleSend = async () => {
    if (!replyDraft.trim()) return;
    const text = replyDraft.trim();
    setReplyDraft('');
    setBusy(true);
    try {
      const afterUser = await collabHubApi.appendThreadMessage(sessionId, activeThread.id, {
        role: 'user',
        senderName: 'You',
        contentText: text,
      });
      onThreadChange(afterUser);
      const ac = new AbortController();
      const contextLines = afterUser.messages
        .slice(-4)
        .map((m) => `${m.senderName || m.role}: ${m.contentText}`)
        .join('\n');
      const reply = await runSingleEnginePrompt({
        preferredHarness: activeHarness || 'codex',
        cwd: workspaceRoot || '.',
        systemPrompt: `Respond inside a focused sub-thread without altering main timeline. Context:\n${contextLines}`,
        userPrompt: text,
        cliHarnesses,
        cliPrefsMap,
        localModels,
        isZh,
        signal: ac.signal,
      });
      const afterBot = await collabHubApi.appendThreadMessage(sessionId, activeThread.id, {
        role: 'assistant',
        senderName: activeHarness,
        contentText: reply.text,
      });
      onThreadChange(afterBot);
    } finally {
      setBusy(false);
    }
  };

  const handlePromote = async () => {
    setBusy(true);
    try {
      const res = await collabHubApi.promoteThread(sessionId, activeThread.id);
      onThreadChange({ ...activeThread, promotedSessionId: res.sessionId });
      onOpenSession?.(res.sessionId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      data-testid="session-thread-panel"
      className="flex h-full w-88 shrink-0 flex-col border-l text-xs"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
    >
      <header
        className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquarePlus className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
          <div className="min-w-0">
            <div className="truncate font-semibold">{activeThread.title}</div>
            <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '子线程讨论（不污染主时间线）' : 'Side Thread'}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePromote()}
            className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <ArrowUpRight className="h-3 w-3 shrink-0" />
            <span>{isZh ? '晋升正式会话' : 'Promote'}</span>
          </button>
          <button type="button" onClick={onClose} className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {activeThread.messages.map((m) => (
          <div
            key={m.id}
            className="rounded-xl border p-2.5 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <div className="mb-1 text-[10px] font-semibold" style={{ color: 'var(--mo-fg-muted)' }}>
              {m.senderName || m.role}
            </div>
            {m.role === 'assistant' ? (
              <RichAnswerCard content={m.contentText} />
            ) : (
              <div className="whitespace-pre-wrap leading-relaxed">{m.contentText}</div>
            )}
          </div>
        ))}
      </div>

      <div className="flex gap-1.5 border-t p-3" style={{ borderColor: 'var(--mo-border-default)' }}>
        <UiInput
          value={replyDraft}
          onChange={(e) => setReplyDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder={isZh ? '在子线程中追问或细化...' : 'Reply in thread...'}
        />
        <button
          type="button"
          disabled={busy || !replyDraft.trim()}
          onClick={() => void handleSend()}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl disabled:opacity-45"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );
}

export function CompanionAtAGlanceDrawer({
  open,
  isZh,
  botId,
  botName,
  onQuoteTodo,
  onClose,
}: {
  open: boolean;
  isZh: boolean;
  botId: string | null;
  botName: string;
  onQuoteTodo: (text: string) => void;
  onClose: () => void;
}) {
  const [glance, setGlance] = useState<CompanionGlanceState | null>(null);
  const [todoDraft, setTodoDraft] = useState('');
  const [dueDraft, setDueDraft] = useState('Today');
  const [hostDraft, setHostDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!botId) return;
    try {
      const g = await collabHubApi.getGlance(botId);
      setGlance(g);
      setHostDraft(g.hostDeviceLabel);
    } catch {
      // ignore
    }
  }, [botId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!open || !botId) return null;

  return (
    <aside
      data-testid="companion-glance-drawer"
      className="flex h-full w-88 shrink-0 flex-col border-l text-xs"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
    >
      <header
        className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
      >
        <div className="min-w-0">
          <div className="truncate font-semibold">{isZh ? `${botName} · 一览 (At a Glance)` : `${botName} · At a Glance`}</div>
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh ? '主动待办巡检 · 产出物 · 运行主机' : 'Todos · Outputs · Host'}
          </div>
        </div>
        <button type="button" onClick={onClose} className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg">
          <X className="h-3.5 w-3.5" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {/* Host Ownership */}
        <section className="space-y-1.5 rounded-xl border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}>
          <div className="font-semibold">{isZh ? '主运行电脑 (Main Computer)' : 'Main Computer'}</div>
          <div className="flex gap-1.5">
            <UiInput value={hostDraft} onChange={(e) => setHostDraft(e.target.value)} />
            <button
              type="button"
              onClick={() =>
                void collabHubApi.updateGlance(botId, { hostDeviceLabel: hostDraft }).then(setGlance)
              }
              className="mo-hover shrink-0 cursor-pointer rounded-lg border px-2.5 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {isZh ? '迁移主机' : 'Move'}
            </button>
          </div>
        </section>

        {/* Todos & Active Scan */}
        <section className="space-y-2 rounded-xl border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{isZh ? '待办清单 (Todos)' : 'Todos'}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void collabHubApi
                  .scanTodos(botId)
                  .then(setGlance)
                  .finally(() => setBusy(false));
              }}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <RefreshCw className={`h-2.5 w-2.5 ${busy ? 'animate-spin' : ''}`} />
              <span>{isZh ? '帮我查待办' : 'Check for me'}</span>
            </button>
          </div>

          <label className="flex cursor-pointer items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--mo-fg-muted)' }}>
              <CalendarClock className="h-3 w-3" />
              {isZh ? '工作日 09:00 自动静默巡检' : 'Check every weekday 9:00'}
            </span>
            <input
              type="checkbox"
              checked={Boolean(glance?.dailyTodoCheckEnabled)}
              onChange={(e) =>
                void collabHubApi
                  .updateGlance(botId, { dailyTodoCheckEnabled: e.target.checked })
                  .then(setGlance)
              }
              className="h-3.5 w-3.5 accent-current"
            />
          </label>

          <div className="flex gap-1.5">
            <UiInput
              value={todoDraft}
              onChange={(e) => setTodoDraft(e.target.value)}
              placeholder={isZh ? '新增待办...' : 'Add todo...'}
            />
            <UiInput value={dueDraft} onChange={(e) => setDueDraft(e.target.value)} className="w-20" />
            <button
              type="button"
              disabled={!todoDraft.trim()}
              onClick={() =>
                void collabHubApi
                  .addTodo(botId, { title: todoDraft.trim(), dueAt: dueDraft })
                  .then(() => {
                    setTodoDraft('');
                    return load();
                  })
              }
              className="mo-hover inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1">
            {(glance?.todos ?? []).map((todo) => (
              <div
                key={todo.id}
                className="flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                <button
                  type="button"
                  onClick={() => void collabHubApi.toggleTodo(botId, todo.id).then(setGlance)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                >
                  <Check className={`h-3 w-3 shrink-0 ${todo.status === 'done' ? 'opacity-100' : 'opacity-25'}`} />
                  <span className={`truncate ${todo.status === 'done' ? 'line-through opacity-55' : ''}`}>
                    {todo.title}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onQuoteTodo(todo.title)}
                  className="mo-hover cursor-pointer p-0.5"
                  title={isZh ? '引用到输入框' : 'Quote'}
                >
                  <Quote className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void collabHubApi.deleteTodo(botId, todo.id).then(setGlance)}
                  className="cursor-pointer p-0.5 text-red-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Outputs */}
        <section className="space-y-1.5 rounded-xl border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}>
          <div className="flex items-center gap-1.5 font-semibold">
            <FileOutput className="h-3.5 w-3.5" />
            <span>{isZh ? '近期产出物 (Outputs)' : 'Outputs'}</span>
          </div>
          {(glance?.outputs ?? []).length === 0 ? (
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '对话交付的文件与报告将自动汇总于此。' : 'Generated deliverables appear here.'}
            </div>
          ) : (
            (glance?.outputs ?? []).map((out) => (
              <div key={out.id} className="rounded-lg border px-2 py-1 text-[11px]" style={{ borderColor: 'var(--mo-border-default)' }}>
                <div className="font-medium">{out.title}</div>
                <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>{out.pathOrUrl}</div>
              </div>
            ))
          )}
        </section>
      </div>
    </aside>
  );
}

export function InputHandoffModal({
  open,
  isZh,
  sessionId,
  botId,
  onClose,
}: {
  open: boolean;
  isZh: boolean;
  sessionId: string | null;
  botId?: string | null;
  onClose: () => void;
}) {
  const [kind, setKind] = useState('otp_2fa');
  const [targetLabel, setTargetLabel] = useState('GitHub / Production SSH');
  const [secretValue, setSecretValue] = useState('');
  const [items, setItems] = useState<InputHandoffRequest[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await collabHubApi.listInputHandoffs();
      setItems(Array.isArray(list) ? list : []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!open) return null;

  const handleSubmitSecret = async () => {
    if (!secretValue.trim()) return;
    setBusy(true);
    try {
      const created = await collabHubApi.createInputHandoff({
        sessionId: sessionId ?? undefined,
        botId: botId ?? undefined,
        kind,
        targetLabel: targetLabel.trim() || 'Protected Target',
        prompt: isZh ? '由用户安全输入交接（模型不可见）' : 'Direct user input handoff',
      });
      await collabHubApi.submitInputHandoff(created.id, secretValue);
      setSecretValue('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div
        data-testid="input-handoff-modal"
        className="w-full max-w-md space-y-3 rounded-2xl border p-4 text-xs shadow-2xl"
        style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <KeyRound className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{isZh ? '安全输入交接 (Zero-Leak Input Handoff)' : 'Zero-Leak Input Handoff'}</span>
          </div>
          <button type="button" onClick={onClose} className="mo-hover cursor-pointer rounded-lg p-1">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {isZh
            ? '输入的密码、2FA 验证码或 Token 将经过污点隔离后仅保留 SHA-256 指纹回执，模型与对话记录全程不可见。'
            : 'Credentials bypass model context completely and store only a SHA-256 taint receipt.'}
        </p>

        <div className="space-y-2">
          <UiSelect
            variant="field"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'otp_2fa', label: isZh ? '2FA / 动态验证码' : '2FA / OTP Code' },
              { value: 'password', label: isZh ? '系统 / SSH 密码' : 'Password / Passphrase' },
              { value: 'api_token', label: isZh ? '临时访问令牌' : 'Temporary API Token' },
            ]}
          />
          <UiInput
            value={targetLabel}
            onChange={(e) => setTargetLabel(e.target.value)}
            placeholder={isZh ? '目标窗口或服务名' : 'Target window or host'}
          />
          <UiInput
            type="password"
            value={secretValue}
            onChange={(e) => setSecretValue(e.target.value)}
            placeholder={isZh ? '输入敏感口令（不会发送给大模型）' : 'Enter secret directly (isolated)'}
          />
          <button
            type="button"
            disabled={busy || !secretValue.trim()}
            onClick={() => void handleSubmitSecret()}
            className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl font-medium disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>{isZh ? '加密注入并生成污点回执' : 'Inject with Taint Receipt'}</span>
          </button>
        </div>

        {items.length > 0 && (
          <div className="max-h-36 space-y-1.5 overflow-y-auto border-t pt-2" style={{ borderColor: 'var(--mo-border-default)' }}>
            {items.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1 font-medium">
                    <ShieldCheck className="h-3 w-3 text-emerald-500" />
                    <span className="truncate">{item.targetLabel}</span>
                  </div>
                  <div className="font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                    {item.maskedReceipt ?? 'pending'} · {item.taintHash ?? ''}
                  </div>
                </div>
                <span className="rounded-full px-1.5 py-0.5 text-[9px]" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                  {item.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
