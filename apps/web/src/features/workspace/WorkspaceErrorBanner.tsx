import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Clock, Copy, Pencil, RefreshCw, Shuffle } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiSelect, type UiSelectOption } from '../../components/ui';
import { copyTextToClipboard } from '../../lib/clipboard';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { saveLocalCliPref, type LocalCliPeerPref } from '../models/modelPrefs';
import {
  clearSelectionCooldown,
  formatCooldownRemaining,
  getActiveCooldown,
} from './cooldownTracker';
import {
  isContextOverflowErrorMessage,
  TRIGGER_CONTEXT_COMPACT_EVENT,
} from './contextCompaction';
import type { ResolvedRoute, SessionMessage } from './workspaceTypes';

export interface WorkspaceErrorBannerProps {
  errText: string;
  isZh?: boolean;
  activeHarness: string;
  cliHarnesses: LocalCliHarnessInfo[];
  resolvedCliKind?: string;
  copiedLoginCmd: boolean;
  onCopiedLoginCmdChange: (copied: boolean) => void;
  onSetCliCredentialMode: (mode: 'native' | 'bridge') => void;
  onSetCliPrefsMap: (next: Record<string, LocalCliPeerPref>) => void;
  onClearError: () => void;
  messages: SessionMessage[];
  streaming: boolean;
  modelSelection?: string;
  modelSourceOptions?: UiSelectOption[];
  onRetryPrompt: (prompt: string, credOverride?: 'native' | 'bridge') => void;
  onRetryWithModel?: (prompt: string, nextSelection: string) => void;
  onEditPrompt?: (prompt: string) => void;
}

const REDUNDANT_USER_REJECTION_PHRASES = [
  'permission rejected by user',
  'user rejected',
  'action declined by user',
  'approval denied by user',
  'cancelled by user',
  'canceled by user',
];

export function shouldSuppressRedundantRejectionBanner(errText: string): boolean {
  const clean = errText.trim().toLowerCase();
  if (!clean) return false;
  if (
    /\b(401|403|404|413|429|500|502|503|econnrefused|etimedout|quota|rate[\s_-]?limit)\b/.test(
      clean,
    )
  ) {
    return false;
  }
  return REDUNDANT_USER_REJECTION_PHRASES.some((phrase) => clean.includes(phrase));
}

export function WorkspaceErrorBanner({
  errText,
  isZh = false,
  activeHarness,
  cliHarnesses,
  resolvedCliKind,
  copiedLoginCmd,
  onCopiedLoginCmdChange,
  onSetCliCredentialMode,
  onSetCliPrefsMap,
  onClearError,
  messages,
  streaming,
  modelSelection,
  modelSourceOptions = [],
  onRetryPrompt,
  onRetryWithModel,
  onEditPrompt,
}: WorkspaceErrorBannerProps) {
  const { t } = useI18n();
  const lower = errText.toLowerCase();
  const isCliAuthError =
    errText.includes('[CLI_LOGIN_REQUIRED]') ||
    lower.includes('has no credential configured') ||
    lower.includes('not logged in') ||
    lower.includes('login required') ||
    lower.includes('please set an auth method') ||
    lower.includes('gemini api key is missing') ||
    lower.includes('opencode auth login') ||
    lower.includes('authentication required') ||
    lower.includes('agent login') ||
    lower.includes('cursor_api_key');
  const isStallError = errText.includes('[CLI_TURN_STALLED]');
  const isToolLoopError = errText.includes('[CLI_TOOL_LOOP_DETECTED]');
  const isRateLimited = errText.includes('[CLI_RATE_LIMITED]');
  const isModelUnavailable = errText.includes('[CLI_MODEL_UNAVAILABLE]');
  const isUpstreamUnreachable = errText.includes('[CLI_UPSTREAM_UNREACHABLE]');
  const isContextOverflow = isContextOverflowErrorMessage(errText);
  const isLoopbackRefused =
    errText.includes('upstream_loopback_refused') ||
    (lower.includes('econnrefused') &&
      (lower.includes('127.0.0.1') || lower.includes('localhost') || lower.includes('::1')));
  const cleanText = errText
    .replace(/^\[CLI_LOGIN_REQUIRED\]\s*/, '')
    .replace(/^\[CLI_TURN_STALLED\]\s*/, '')
    .replace(/^\[CLI_TOOL_LOOP_DETECTED\]\s*/, '')
    .replace(/^\[CLI_CONTEXT_OVERFLOW\]\s*/, '')
    .replace(/^\[CLI_RATE_LIMITED\]\s*/, '')
    .replace(/^\[CLI_MODEL_UNAVAILABLE\]\s*/, '')
    .replace(/^\[CLI_UPSTREAM_UNREACHABLE\]\s*/, '');
  const selectedCliKind =
    resolvedCliKind ??
    (lower.includes('kimi')
      ? 'kimi-code'
      : lower.includes('deepseek') || /\bdsh\b/.test(lower)
        ? 'deepseek-harness'
        : lower.includes('gemini')
        ? 'gemini-cli'
        : lower.includes('opencode')
          ? 'opencode'
          : lower.includes('cursor') || lower.includes('agent login')
            ? 'cursor-agent'
            : lower.includes('codex')
              ? 'codex'
              : lower.includes('claude')
                ? 'claude-code'
                : lower.includes('qoder')
                  ? 'qoder'
                  : lower.includes('qwen')
                    ? 'qwen-code'
                    : lower.includes('workbuddy')
                      ? 'workbuddy'
                      : lower.includes('codebuddy')
                        ? 'codebuddy'
                        : lower.includes('taiyi') || lower.includes('太一')
                          ? 'taiyi'
                          : activeHarness);
  const matchedHarness = cliHarnesses.find((h) => h.kind === selectedCliKind);
  const loginCommand =
    matchedHarness?.loginCommand ||
    (selectedCliKind === 'kimi-code'
      ? 'kimi login'
      : selectedCliKind === 'deepseek-harness'
        ? 'export DEEPSEEK_API_KEY=<key> && dsh web'
        : selectedCliKind === 'gemini-cli'
        ? 'gemini'
        : selectedCliKind === 'opencode'
          ? 'opencode auth login'
          : selectedCliKind === 'cursor-agent'
            ? 'cursor-agent login'
            : selectedCliKind === 'codex'
              ? 'codex login'
              : selectedCliKind === 'qoder'
                ? 'qodercli login'
                : selectedCliKind === 'qwen-code'
                  ? 'qwen'
                  : selectedCliKind === 'workbuddy'
                    ? 'workbuddy'
                    : selectedCliKind === 'codebuddy'
                      ? 'codebuddy'
                      : selectedCliKind === 'taiyi'
                        ? 'taiyi doctor'
                        : 'claude login');

  const lastUserPrompt = [...messages]
    .reverse()
    .find((m) => m.role === 'user' && m.contentText?.trim())
    ?.contentText?.trim();

  const altOptions = useMemo(
    () =>
      modelSourceOptions.filter(
        (opt) => opt.value !== modelSelection && opt.value !== 'none',
      ),
    [modelSourceOptions, modelSelection],
  );
  const [altSelection, setAltSelection] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const activeCooldown = useMemo(
    () => getActiveCooldown(modelSelection, nowMs),
    [modelSelection, nowMs],
  );
  useEffect(() => {
    if (!activeCooldown) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeCooldown]);
  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    window.addEventListener('mateone:cooldowns-changed', sync);
    return () => window.removeEventListener('mateone:cooldowns-changed', sync);
  }, []);
  useEffect(() => {
    if (!altSelection || !altOptions.some((o) => o.value === altSelection)) {
      const preferred =
        altOptions.find((o) => !getActiveCooldown(o.value, nowMs) && o.value.startsWith('local::ollama::')) ??
        altOptions.find((o) => !getActiveCooldown(o.value, nowMs) && o.value.startsWith('cli::')) ??
        altOptions.find((o) => !getActiveCooldown(o.value, nowMs)) ??
        altOptions[0];
      setAltSelection(preferred?.value ?? '');
    }
  }, [altOptions, altSelection, nowMs]);

  if (shouldSuppressRedundantRejectionBanner(errText)) {
    return null;
  }

  return (
    <div
      className="w-full rounded-xl border px-3.5 py-2.5 text-xs"
      style={{
        borderColor: 'color-mix(in srgb, var(--mo-status-error) 32%, var(--mo-border-default))',
        backgroundColor: 'var(--mo-bg-surface)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <div className="flex items-start gap-2">
        <AlertCircle
          className="mt-0.5 h-3.5 w-3.5 shrink-0"
          style={{ color: 'var(--mo-status-error)' }}
        />
        <div className="min-w-0 flex-1 space-y-2">
          {(isStallError ||
            isToolLoopError ||
            isRateLimited ||
            isModelUnavailable ||
            isUpstreamUnreachable ||
            isContextOverflow ||
            isLoopbackRefused) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-composer-bg)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {isStallError
                  ? t('errorBanner.stallTag')
                  : isToolLoopError
                    ? t('errorBanner.toolLoopTag')
                    : isRateLimited
                      ? t('errorBanner.rateLimitTag')
                      : isModelUnavailable
                        ? t('errorBanner.modelUnavailableTag')
                        : isContextOverflow
                          ? t('errorBanner.contextOverflowTag')
                          : isLoopbackRefused
                            ? t('errorBanner.loopbackTag')
                            : t('errorBanner.upstreamTag')}
              </span>
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {isStallError
                  ? t('errorBanner.stallDesc')
                  : isToolLoopError
                    ? t('errorBanner.toolLoopDesc')
                    : isRateLimited
                      ? t('errorBanner.rateLimitDesc')
                      : isModelUnavailable
                        ? t('errorBanner.modelUnavailableDesc')
                        : isContextOverflow
                          ? t('errorBanner.contextOverflowDesc')
                          : isLoopbackRefused
                            ? t('errorBanner.loopbackDesc')
                            : t('errorBanner.upstreamDesc')}
              </span>
            </div>
          )}
          <div
            className="whitespace-pre-wrap break-words leading-relaxed"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            {cleanText}
          </div>
          {(isCliAuthError || isModelUnavailable) && (
            <div className="flex flex-wrap items-center gap-2">
              {isCliAuthError && (
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(loginCommand);
                    onCopiedLoginCmdChange(true);
                    setTimeout(() => onCopiedLoginCmdChange(false), 1500);
                  }}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {copiedLoginCmd ? (
                    <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>
                    {copiedLoginCmd
                      ? t('errorBanner.copiedCmd', { cmd: loginCommand })
                      : t('errorBanner.copyCmdBtn', { cmd: loginCommand })}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onSetCliCredentialMode('bridge');
                  if (selectedCliKind) {
                    onSetCliPrefsMap(
                      saveLocalCliPref(selectedCliKind, { credentialMode: 'bridge' }),
                    );
                  }
                  onClearError();
                  if (lastUserPrompt && !streaming) {
                    onRetryPrompt(lastUserPrompt, 'bridge');
                  }
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Shuffle className="h-3 w-3" />
                <span>{t('errorBanner.switchBridgeProxy')}</span>
              </button>
            </div>
          )}
          {lastUserPrompt && !streaming && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="error-retry-btn"
                onClick={() => onRetryPrompt(lastUserPrompt)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-composer-bg)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <RefreshCw className="h-3 w-3" />
                <span>{t('errorBanner.retryBtn')}</span>
              </button>

              {onRetryWithModel && altOptions.length > 0 && altSelection && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="w-44">
                    <UiSelect
                      variant="toolbar"
                      align="right"
                      minMenuWidth={300}
                      ariaLabel={t('errorBanner.pickAltAria')}
                      value={altSelection}
                      onChange={setAltSelection}
                      options={altOptions}
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="error-switch-retry-btn"
                    onClick={() => onRetryWithModel(lastUserPrompt, altSelection)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>{t('errorBanner.switchRetryBtn')}</span>
                  </button>
                </div>
              )}

              {isContextOverflow && (
                <button
                  type="button"
                  data-testid="error-compact-context-btn"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent(TRIGGER_CONTEXT_COMPACT_EVENT));
                    onClearError();
                  }}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <span>{t('errorBanner.compactContextBtn')}</span>
                </button>
              )}

              {onEditPrompt && (
                <button
                  type="button"
                  onClick={() => onEditPrompt(lastUserPrompt)}
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <Pencil className="h-3 w-3" />
                  <span>{t('errorBanner.editBtn')}</span>
                </button>
              )}

              {activeCooldown && modelSelection && (
                <div
                  data-testid="error-cooldown-pill"
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 text-[11px] text-amber-500"
                >
                  <Clock className="h-3 w-3 shrink-0" />
                  <span>
                    {t('workspace.cooldown.active', {
                      remaining: formatCooldownRemaining(activeCooldown.untilMs - nowMs),
                    })}
                  </span>
                  <button
                    type="button"
                    data-testid="error-cooldown-reset-btn"
                    onClick={() => {
                      clearSelectionCooldown(modelSelection);
                      setNowMs(Date.now());
                    }}
                    className="cursor-pointer underline hover:opacity-80"
                  >
                    {t('workspace.cooldown.reset')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export type { ResolvedRoute };
