import { useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Terminal,
  WrapText,
} from 'lucide-react';
import { useI18n } from '../i18n';

export const LONG_CODE_COLLAPSE_THRESHOLD = 28;

const SHELL_LANGUAGES = new Set([
  'bash',
  'sh',
  'zsh',
  'shell',
  'console',
  'fish',
  'shellsession',
]);

export function isShellLanguage(lang: string): boolean {
  return SHELL_LANGUAGES.has((lang ?? '').trim().toLowerCase());
}

export function normalizeShellSnippetForTerminal(raw: string): string {
  const trimmed = (raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!trimmed) return '';
  const lines = trimmed.split('\n');
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  const allDollarPrefixed =
    nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*\$\s+/.test(l) || /^\s*#/.test(l));
  if (!allDollarPrefixed) return trimmed;
  return lines.map((l) => l.replace(/^\s*\$\s+/, '')).join('\n').trim();
}

export interface CodeBlockCardProps {
  lang: string;
  rawText: string;
  isStreaming?: boolean;
  copyButton: ReactNode;
  children: ReactNode;
}

export function CodeBlockCard({
  lang,
  rawText,
  isStreaming = false,
  copyButton,
  children,
}: CodeBlockCardProps) {
  const { t } = useI18n();
  const lineCount = rawText ? rawText.replace(/\r\n/g, '\n').split('\n').length : 0;
  const isLong = !isStreaming && lineCount > LONG_CODE_COLLAPSE_THRESHOLD;
  const [wrapped, setWrapped] = useState(false);
  const [collapsed, setCollapsed] = useState(isLong);
  const [sentToTerm, setSentToTerm] = useState(false);

  useEffect(() => {
    if (isStreaming) {
      setCollapsed(false);
    }
  }, [isStreaming]);

  const showTerminalBtn = isShellLanguage(lang) && !isStreaming && rawText.trim().length > 0;

  const handleSendToTerminal = () => {
    const command = normalizeShellSnippetForTerminal(rawText);
    if (!command) return;
    const w = window as unknown as { __mateonePendingTerminalCmd?: string };
    w.__mateonePendingTerminalCmd = command;
    window.dispatchEvent(
      new CustomEvent('mateone:prefill-terminal', { detail: { command } }),
    );
    setSentToTerm(true);
    window.setTimeout(() => setSentToTerm(false), 1200);
  };

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-code-bg)',
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-1.5 border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono font-medium">
          <Code2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{lang}</span>
          {lineCount >= 2 && (
            <span
              className="rounded px-1.5 py-px font-sans text-[10px] font-normal tabular-nums opacity-80"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              {t('codeBlock.linesCount', { count: lineCount })}
            </span>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {showTerminalBtn && (
            <button
              type="button"
              data-testid="code-block-terminal-btn"
              onClick={handleSendToTerminal}
              title={t('codeBlock.sendToTerminalTitle')}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
              style={{ color: sentToTerm ? 'var(--mo-diff-add-fg)' : 'var(--mo-fg-muted)' }}
            >
              {sentToTerm ? (
                <Check className="h-3 w-3" />
              ) : (
                <Terminal className="h-3 w-3" />
              )}
              <span className="hidden sm:inline">{t('codeBlock.sendToTerminal')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="code-block-wrap-toggle"
            aria-pressed={wrapped}
            onClick={() => setWrapped((v) => !v)}
            title={t(wrapped ? 'codeBlock.wrapOff' : 'codeBlock.wrapOn')}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
            style={{
              backgroundColor: wrapped ? 'var(--mo-pill-bg)' : 'transparent',
              color: wrapped ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            <WrapText className="h-3 w-3" />
            <span className="hidden sm:inline">
              {t(wrapped ? 'codeBlock.wrapOff' : 'codeBlock.wrapOn')}
            </span>
          </button>
          {isLong && (
            <button
              type="button"
              data-testid="code-block-collapse-toggle"
              onClick={() => setCollapsed((v) => !v)}
              className="mo-hover inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px]"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              {collapsed ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronUp className="h-3 w-3" />
              )}
              <span className="hidden sm:inline">
                {collapsed ? t('codeBlock.expandAll', { count: lineCount }) : t('codeBlock.collapse')}
              </span>
            </button>
          )}
          {copyButton}
        </div>
      </div>

      <div className={`relative ${collapsed ? 'max-h-[340px] overflow-hidden' : ''}`}>
        <pre
          className={`p-3 font-mono text-[12.5px] leading-relaxed ${
            wrapped ? 'whitespace-pre-wrap break-words overflow-x-hidden' : 'overflow-x-auto'
          }`}
        >
          {children}
        </pre>
        {collapsed && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-center pb-3 pt-14"
            style={{
              background:
                'linear-gradient(to top, var(--mo-code-bg) 35%, transparent)',
            }}
          >
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="mo-hover pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium shadow-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <ChevronDown className="h-3 w-3" />
              <span>{t('codeBlock.expandAll', { count: lineCount })}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
