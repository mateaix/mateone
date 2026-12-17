import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Radar,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { ProviderDescriptor } from '../features/models/types';
import { UiButton, UiInput } from './ui';
import {
  executeSetupPlan,
  parseSetupIntent,
  type SetupDraftPlan,
  type SetupExecutionResult,
  type SetupScope,
} from '../lib/setupConcierge';

interface QuickSuggestion {
  labelKey: string;
  promptKey: string;
  autoRun?: boolean;
}

const SUGGESTIONS_BY_SCOPE: Record<SetupScope, QuickSuggestion[]> = {
  im: [
    { labelKey: 'concierge.s.im.1.l', promptKey: 'concierge.s.im.1.p' },
    { labelKey: 'concierge.s.im.2.l', promptKey: 'concierge.s.im.2.p' },
    { labelKey: 'concierge.s.im.3.l', promptKey: 'concierge.s.im.3.p' },
    { labelKey: 'concierge.s.im.4.l', promptKey: 'concierge.s.im.4.p' },
  ],
  connection: [
    { labelKey: 'concierge.s.conn.1.l', promptKey: 'concierge.s.conn.1.p', autoRun: true },
    { labelKey: 'concierge.s.conn.2.l', promptKey: 'concierge.s.conn.2.p' },
    { labelKey: 'concierge.s.conn.3.l', promptKey: 'concierge.s.conn.3.p' },
    { labelKey: 'concierge.s.conn.4.l', promptKey: 'concierge.s.conn.4.p' },
  ],
  models: [
    { labelKey: 'concierge.s.models.1.l', promptKey: 'concierge.s.models.1.p', autoRun: true },
    { labelKey: 'concierge.s.models.2.l', promptKey: 'concierge.s.models.2.p' },
    { labelKey: 'concierge.s.models.3.l', promptKey: 'concierge.s.models.3.p' },
    { labelKey: 'concierge.s.models.4.l', promptKey: 'concierge.s.models.4.p' },
  ],
  all: [
    { labelKey: 'concierge.s.all.1.l', promptKey: 'concierge.s.all.1.p' },
    { labelKey: 'concierge.s.all.2.l', promptKey: 'concierge.s.all.2.p' },
    { labelKey: 'concierge.s.all.3.l', promptKey: 'concierge.s.all.3.p', autoRun: true },
    { labelKey: 'concierge.s.all.4.l', promptKey: 'concierge.s.all.4.p' },
  ],
  companions: [
    { labelKey: 'concierge.s.comp.1.l', promptKey: 'concierge.s.comp.1.p' },
    { labelKey: 'concierge.s.comp.2.l', promptKey: 'concierge.s.comp.2.p' },
    { labelKey: 'concierge.s.comp.3.l', promptKey: 'concierge.s.comp.3.p' },
    { labelKey: 'concierge.s.comp.4.l', promptKey: 'concierge.s.comp.4.p' },
  ],
  tasks: [
    { labelKey: 'concierge.s.tasks.1.l', promptKey: 'concierge.s.tasks.1.p' },
    { labelKey: 'concierge.s.tasks.2.l', promptKey: 'concierge.s.tasks.2.p' },
    { labelKey: 'concierge.s.tasks.3.l', promptKey: 'concierge.s.tasks.3.p' },
  ],
};

export function SetupConciergeCard({
  scope = 'all',
  initialInput,
  initialTriggerKey,
  compact = false,
  title,
  subtitle,
  catalogProviders,
  onCompleted,
  onStartCompanion,
  onOpenSession,
}: {
  scope?: SetupScope;
  initialInput?: string;
  initialTriggerKey?: number;
  compact?: boolean;
  title?: string;
  subtitle?: string;
  catalogProviders?: ProviderDescriptor[];
  onCompleted?: (result: SetupExecutionResult) => void;
  onStartCompanion?: (bot: NonNullable<SetupExecutionResult['createdBot']>) => void;
  onOpenSession?: (sessionId: string) => void;
}) {
  const { t, locale } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [input, setInput] = useState(initialInput ?? '');
  const [plan, setPlan] = useState<SetupDraftPlan | null>(null);
  const [editedValues, setEditedValues] = useState<Record<string, string>>({});
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [executing, setExecuting] = useState(false);
  const [result, setResult] = useState<SetupExecutionResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialInput !== undefined && initialTriggerKey !== undefined) {
      setInput(initialInput);
      setPlan(null);
      setResult(null);
      setErrorMsg(null);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [initialInput, initialTriggerKey]);

  const placeholderText =
    scope === 'im'
      ? t('concierge.phIm')
      : scope === 'connection'
        ? t('concierge.phConn')
        : scope === 'models'
          ? t('concierge.phModels')
          : scope === 'companions'
            ? t('concierge.phCompanions')
            : scope === 'tasks'
              ? t('concierge.phTasks')
              : t('concierge.phDefault');

  const defaultTitle =
    title ??
    (scope === 'im'
      ? t('concierge.titleIm')
      : scope === 'connection'
        ? t('concierge.titleConn')
        : scope === 'companions'
          ? t('concierge.titleCompanions')
          : scope === 'tasks'
            ? t('concierge.titleTasks')
            : t('concierge.titleDefault'));

  const defaultSubtitle =
    subtitle ??
    (scope === 'im'
      ? t('concierge.subIm')
      : scope === 'connection'
        ? t('concierge.subConn')
        : scope === 'companions'
          ? t('concierge.subCompanions')
          : scope === 'tasks'
            ? t('concierge.subTasks')
            : t('concierge.subDefault'));

  const runExecute = async (targetPlan: SetupDraftPlan, edits: Record<string, string>) => {
    setExecuting(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const execRes = await executeSetupPlan(targetPlan, edits, locale);
      setResult(execRes);
      onCompleted?.(execRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('concierge.execFailed'));
    } finally {
      setExecuting(false);
    }
  };

  const handleAnalyze = async (rawOverride?: string, autoRunIfReady = false) => {
    const raw = (rawOverride ?? input).trim();
    if (!raw) return;
    setErrorMsg(null);
    setResult(null);
    const parsed = parseSetupIntent(raw, scope, catalogProviders, locale);
    setPlan(parsed);
    setEditedValues({});
    setRevealedKeys({});

    if (parsed.autoExecutable || autoRunIfReady) {
      await runExecute(parsed, {});
    }
  };

  const suggestions = SUGGESTIONS_BY_SCOPE[scope];

  return (
    <section
      className={`rounded-2xl border ${compact ? 'p-4' : 'p-5'} space-y-3`}
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-composer-border)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{defaultTitle}</span>
          </h3>
          {!compact && (
            <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {defaultSubtitle}
            </p>
          )}
        </div>
        {(plan || result) && (
          <button
            type="button"
            onClick={() => {
              setPlan(null);
              setResult(null);
              setErrorMsg(null);
            }}
            className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label={t('concierge.resetAria')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Conversational Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAnalyze();
        }}
        className="flex items-center gap-2 rounded-2xl border px-3 py-1.5"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={placeholderText}
          className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none"
          style={{ color: 'var(--mo-fg-primary)' }}
        />
        <button
          type="submit"
          disabled={!input.trim() || executing}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-opacity disabled:cursor-not-allowed disabled:opacity-35"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          aria-label={t('concierge.analyzeAria')}
        >
          {executing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
        </button>
      </form>

      {/* Quick Conversational Prompt Pills */}
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((item) => {
          const label = t(item.labelKey);
          const prompt = t(item.promptKey);
          return (
            <button
              key={item.labelKey}
              type="button"
              onClick={() => {
                setInput(prompt);
                if (item.autoRun) {
                  void handleAnalyze(prompt, true);
                } else {
                  setPlan(null);
                  setResult(null);
                  setErrorMsg(null);
                  inputRef.current?.focus();
                }
              }}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {item.autoRun && <Radar className="h-3 w-3 text-emerald-500" />}
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Parsed Intent Preview & Confirm Card */}
      {plan && !result && (
        <div
          className="space-y-3 rounded-xl border p-3.5 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {plan.title}
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {plan.summary}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {plan.setupUrl && (
                <a
                  href={plan.setupUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium text-blue-500 hover:underline"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                >
                  <span>{t('concierge.getApiKey')}</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                {plan.kind}
              </span>
            </div>
          </div>

          {plan.fields.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {plan.fields.map((field) => {
                const currentVal = editedValues[field.key] ?? field.value;
                const isRevealed = Boolean(revealedKeys[field.key]);
                const inputType = field.masked && !isRevealed ? 'password' : 'text';
                return (
                  <label key={field.key} className="space-y-1 text-[11px]">
                    <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {field.label}
                    </span>
                    <div className="relative flex items-center">
                      <UiInput
                        type={inputType}
                        value={currentVal}
                        onChange={(e) =>
                          setEditedValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        className="w-full pr-7 font-mono text-[11px]"
                      />
                      {field.masked && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedKeys((prev) => ({ ...prev, [field.key]: !prev[field.key] }))
                          }
                          className="mo-hover absolute right-1.5 cursor-pointer rounded p-1"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          aria-label={t('concierge.toggleVisAria')}
                        >
                          {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </button>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          )}

          {plan.missingHint && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-600 dark:text-amber-300">
              {plan.missingHint}
            </div>
          )}

          {plan.kind !== 'help' && (
            <div className="flex items-center justify-end gap-2 pt-1">
              <UiButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPlan(null);
                  setErrorMsg(null);
                }}
              >
                {t('common.cancel')}
              </UiButton>
              <UiButton
                variant="primary"
                size="sm"
                disabled={executing}
                onClick={() => void runExecute(plan, editedValues)}
              >
                {executing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {executing
                    ? t('setupCard.statusRunning')
                    : plan.kind === 'bot_create' ||
                        plan.kind === 'task_create' ||
                        plan.kind === 'goal_create' ||
                        plan.kind === 'schedule_create'
                      ? t('concierge.confirmCreate')
                      : t('concierge.confirmTest')}
                </span>
              </UiButton>
            </div>
          )}
        </div>
      )}

      {/* Execution Result Card */}
      {result && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            result.ok
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
          }`}
        >
          <div className="flex items-start gap-2 font-medium">
            {result.ok ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span>{result.message}</span>
          </div>
          {result.details && result.details.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5 pl-5">
              {result.details.map((line) => (
                <span
                  key={line}
                  className="rounded-full border border-current/20 bg-black/5 px-2 py-0.5 font-mono text-[10px] dark:bg-white/5"
                >
                  {line}
                </span>
              ))}
            </div>
          )}
          {(result.createdBot && onStartCompanion) || (result.createdSessionId && onOpenSession) ? (
            <div className="mt-2 flex flex-wrap gap-2 pl-5">
              {result.createdBot && onStartCompanion && (
                <UiButton
                  variant="primary"
                  size="sm"
                  onClick={() => onStartCompanion(result.createdBot!)}
                >
                  <span>{t('setupCard.chatWithBot', { name: result.createdBot.name })}</span>
                </UiButton>
              )}
              {result.createdSessionId && onOpenSession && (
                <UiButton
                  variant="primary"
                  size="sm"
                  onClick={() => onOpenSession(result.createdSessionId!)}
                >
                  <span>{t('setupCard.openTaskBtn')}</span>
                </UiButton>
              )}
            </div>
          ) : null}
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2 text-xs text-red-500">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </section>
  );
}
