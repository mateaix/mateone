import { useEffect, useRef, useState } from 'react';
import { ArrowRightCircle, RefreshCw, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiSelect } from '../../components/ui';
import { apiRequest } from '../../lib/api';
import { getConnectionConfig } from '../../lib/connection';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { buildReadyHarnessOptions, pickDefaultReadyHarness } from '../models/cliReadiness';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import { HARNESS_OPTIONS, type SessionMessage, type SessionView } from './workspaceTypes';

export type HandoffDepthMode = 'compact' | 'detailed';

export function buildLocalHandoffBrief(params: {
  sessionTitle?: string | null;
  fromHarness: string;
  toHarness: string;
  workingDir: string;
  messages: SessionMessage[];
  depth: HandoffDepthMode;
}): string {
  const { sessionTitle, fromHarness, toHarness, workingDir, messages, depth } = params;
  const seenAssistant = new Set<string>();
  const deduped: SessionMessage[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    const norm = (m.contentText ?? '').replace(/\s+/g, ' ').trim();
    if (!norm) continue;
    if (m.role === 'assistant') {
      if (seenAssistant.has(norm)) continue;
      seenAssistant.add(norm);
    }
    deduped.unshift(m);
  }

  const picked =
    depth === 'compact' && deduped.length > 5
      ? [deduped[0], ...deduped.slice(-4)]
      : deduped;

  const perCap = depth === 'compact' ? 600 : 2000;
  const lines = picked.map((m) => {
    const body = (m.contentText ?? '').trim();
    const clipped = body.length > perCap ? `${body.slice(0, perCap)}...` : body;
    return `[${m.role}] ${clipped}`;
  });

  const header = [
    `# Session Continuation (${fromHarness} -> ${toHarness})`,
    sessionTitle ? `Source: ${sessionTitle}` : null,
    workingDir ? `Workspace: ${workingDir}` : null,
    `Depth: ${depth} (${picked.length}/${messages.length} turns)`,
  ]
    .filter(Boolean)
    .join('\n');

  return `${header}\n\n${lines.join('\n\n')}`;
}

export function SessionHandoffModal({
  open,
  sessionId,
  sessionTitle,
  currentHarness,
  workingDir,
  messages,
  cliHarnesses = [],
  cliPrefsMap = {},
  onClose,
  onSwitchInPlace,
  onCreateContinuedSession,
}: {
  open: boolean;
  sessionId: string | null;
  sessionTitle?: string | null;
  currentHarness: string;
  workingDir: string;
  messages: SessionMessage[];
  cliHarnesses?: readonly LocalCliHarnessInfo[];
  cliPrefsMap?: Record<string, LocalCliPeerPref>;
  onClose: () => void;
  onSwitchInPlace?: (targetHarness: string) => void;
  onCreateContinuedSession: (session: SessionView, seedPrompt: string) => void;
}) {
  const { t } = useI18n();
  const [targetHarness, setTargetHarness] = useState(currentHarness || 'codex');
  const [depth, setDepth] = useState<HandoffDepthMode>('compact');
  const [brief, setBrief] = useState('');
  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userEditedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    userEditedRef.current = false;
    setTargetHarness(
      cliHarnesses.length > 0
        ? pickDefaultReadyHarness(cliHarnesses, cliPrefsMap, currentHarness)
        : currentHarness || 'codex',
    );
    setError(null);
  }, [open, currentHarness, cliHarnesses, cliPrefsMap]);

  const harnessSelectOptions =
    cliHarnesses.length > 0
      ? buildReadyHarnessOptions(cliHarnesses, cliPrefsMap, {
          ready: t('cli.status.ready'),
          authNeeded: t('cli.status.authNeeded'),
          notInstalled: t('cli.status.notInstalled'),
        })
      : HARNESS_OPTIONS.map((h) => ({ value: h.id, label: h.label }));

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    userEditedRef.current = false;
    const controller = new AbortController();
    const localFallback = buildLocalHandoffBrief({
      sessionTitle,
      fromHarness: currentHarness,
      toHarness: targetHarness,
      workingDir,
      messages,
      depth,
    });
    setBrief(localFallback);
    if (!sessionId) {
      setGenerating(false);
      return () => controller.abort();
    }

    setGenerating(true);
    const cfg = getConnectionConfig();
    fetch(
      `${cfg.localRuntimeUrl}/v1/local/sessions/${encodeURIComponent(sessionId)}/handoff-brief`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetHarness,
          depth,
          workingDir,
          reason: 'continue_in_new_session',
        }),
      },
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { context_prompt?: string; contextPrompt?: string };
      })
      .then((data) => {
        const prompt = data?.contextPrompt ?? data?.context_prompt;
        if (!controller.signal.aborted && !userEditedRef.current && prompt && prompt.trim()) {
          setBrief(prompt);
        }
      })
      .catch(() => {
        // retain local fallback brief
      })
      .finally(() => {
        if (!controller.signal.aborted) setGenerating(false);
      });
    return () => {
      controller.abort();
    };
  }, [open, sessionId, sessionTitle, currentHarness, targetHarness, workingDir, messages, depth]);

  if (!open) return null;

  const handleLaunch = async () => {
    setCreating(true);
    setError(null);
    try {
      const title = sessionTitle
        ? `${sessionTitle} (Cont.)`
        : t('workspace.handoff.defaultTitle');
      const created = await apiRequest<SessionView>('/api/v1/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title,
          harnessKind: targetHarness,
          workingDir: workingDir || '.',
        }),
      });
      onCreateContinuedSession(created, brief);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="session-handoff-modal"
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div>
            <h3 className="text-sm font-semibold">{t('workspace.handoff.title')}</h3>
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('workspace.handoff.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('workspace.handoff.targetCli')}
              </span>
              <UiSelect
                variant="toolbar"
                ariaLabel={t('workspace.handoff.targetCli')}
                value={targetHarness}
                onChange={setTargetHarness}
                options={harnessSelectOptions}
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--mo-border-default)' }}>
              {(['compact', 'detailed'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`handoff-depth-${mode}`}
                  onClick={() => setDepth(mode)}
                  className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium"
                  style={{
                    backgroundColor: depth === mode ? 'var(--mo-bg-elevated)' : 'transparent',
                    color: depth === mode ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  {mode === 'compact'
                    ? t('workspace.handoff.depthCompact')
                    : t('workspace.handoff.depthDetailed')}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              <span>{t('workspace.handoff.briefLabel')}</span>
              {generating && (
                <span className="inline-flex items-center gap-1">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span>{t('workspace.handoff.generating')}</span>
                </span>
              )}
            </div>
            <textarea
              data-testid="session-handoff-brief"
              rows={8}
              value={brief}
              onChange={(e) => {
                userEditedRef.current = true;
                setBrief(e.target.value);
              }}
              className="w-full rounded-xl border p-2.5 font-mono text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-400">
              {error}
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="mo-hover cursor-pointer rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          {onSwitchInPlace && (
            <button
              type="button"
              data-testid="session-handoff-switch-btn"
              onClick={() => onSwitchInPlace(targetHarness)}
              className="mo-hover cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              {t('workspace.handoff.switchInPlace')}
            </button>
          )}
          <button
            type="button"
            data-testid="session-handoff-launch-btn"
            disabled={creating || !brief.trim()}
            onClick={() => void handleLaunch()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <ArrowRightCircle className="h-3.5 w-3.5" />
            <span>
              {creating
                ? t('workspace.handoff.launching')
                : t('workspace.handoff.launchBtn')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
