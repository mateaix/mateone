import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Copy, Pencil, RefreshCw, Shuffle } from 'lucide-react';
import { UiSelect, type UiSelectOption } from '../../components/ui';
import { copyTextToClipboard } from '../../lib/clipboard';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { saveLocalCliPref, type LocalCliPeerPref } from '../models/modelPrefs';
import type { ResolvedRoute, SessionMessage } from './workspaceTypes';

export interface WorkspaceErrorBannerProps {
  errText: string;
  isZh: boolean;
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
  onRetryPrompt: (prompt: string) => void;
  onRetryWithModel?: (prompt: string, nextSelection: string) => void;
  onEditPrompt?: (prompt: string) => void;
}

export function WorkspaceErrorBanner({
  errText,
  isZh,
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
  const isLoopbackRefused =
    errText.includes('upstream_loopback_refused') ||
    (lower.includes('econnrefused') &&
      (lower.includes('127.0.0.1') || lower.includes('localhost') || lower.includes('::1')));
  const cleanText = errText
    .replace(/^\[CLI_LOGIN_REQUIRED\]\s*/, '')
    .replace(/^\[CLI_TURN_STALLED\]\s*/, '')
    .replace(/^\[CLI_TOOL_LOOP_DETECTED\]\s*/, '');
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
  useEffect(() => {
    if (!altSelection || !altOptions.some((o) => o.value === altSelection)) {
      const preferred =
        altOptions.find((o) => o.value.startsWith('local::ollama::')) ??
        altOptions.find((o) => o.value.startsWith('cli::')) ??
        altOptions[0];
      setAltSelection(preferred?.value ?? '');
    }
  }, [altOptions, altSelection]);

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
          {(isStallError || isToolLoopError || isLoopbackRefused) && (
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
                  ? isZh
                    ? '回合超时保护 · Turn Stall Watchdog'
                    : 'Turn Stall Watchdog'
                  : isToolLoopError
                    ? isZh
                      ? '重复工具熔断 · Tool Loop Guard'
                      : 'Tool Loop Guard'
                    : isZh
                      ? '本机服务未启动 · Loopback ECONNREFUSED'
                      : 'Local Loopback Refused'}
              </span>
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {isStallError
                  ? isZh
                    ? '长时间无输出已自动中止，避免任务卡死；可直接点击下方重试。'
                    : 'Stopped automatically after prolonged silence to prevent hung turns.'
                  : isToolLoopError
                    ? isZh
                      ? '检测到相同参数工具连续重复调用，已熔断停止；建议换用模型或调整提示词。'
                      : 'Halted repeated identical tool calls without progress.'
                    : isZh
                      ? '本机端口无服务监听（非云端服务故障），请检查 Ollama / Magpie 或本机代理是否运行。'
                      : 'No process is listening on that local port (check Ollama / Magpie / local proxy).'}
              </span>
            </div>
          )}
          <div
            className="whitespace-pre-wrap break-words leading-relaxed"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            {cleanText}
          </div>
          {isCliAuthError && (
            <div className="flex flex-wrap items-center gap-2">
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
                    ? isZh
                      ? `已复制 ${loginCommand}`
                      : `Copied ${loginCommand}`
                    : isZh
                      ? `复制登录命令 (${loginCommand})`
                      : `Copy ${loginCommand}`}
                </span>
              </button>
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
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Shuffle className="h-3 w-3" />
                <span>{isZh ? '改用 Bridge 代理模式' : 'Switch to Bridge Proxy'}</span>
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
                <span>{isZh ? '重试' : 'Retry'}</span>
              </button>

              {onRetryWithModel && altOptions.length > 0 && altSelection && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="w-44">
                    <UiSelect
                      variant="toolbar"
                      ariaLabel={isZh ? '选择其他模型重试' : 'Switch model to retry'}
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
                    <span>{isZh ? '换模型重试' : 'Switch & Retry'}</span>
                  </button>
                </div>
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
                  <span>{isZh ? '编辑问题' : 'Edit'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export type { ResolvedRoute };
