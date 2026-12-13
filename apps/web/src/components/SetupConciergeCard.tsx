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
  labelZh: string;
  labelEn: string;
  promptZh: string;
  promptEn: string;
  autoRun?: boolean;
}

const SUGGESTIONS_BY_SCOPE: Record<SetupScope, QuickSuggestion[]> = {
  im: [
    {
      labelZh: '接入飞书机器人',
      labelEn: 'Connect Feishu Bot',
      promptZh: '帮我接入飞书机器人，群名「研发协作群」，Webhook：https://open.feishu.cn/open-apis/bot/v2/hook/',
      promptEn: 'Connect Feishu bot "dev-group" with webhook https://open.feishu.cn/open-apis/bot/v2/hook/',
    },
    {
      labelZh: '接入钉钉群机器人',
      labelEn: 'Connect DingTalk',
      promptZh: '帮我接入钉钉群机器人，群名「值班告警群」，Webhook：https://oapi.dingtalk.com/robot/send?access_token=',
      promptEn: 'Connect DingTalk bot "alerts" with webhook https://oapi.dingtalk.com/robot/send?access_token=',
    },
    {
      labelZh: '接入 Telegram Bot',
      labelEn: 'Connect Telegram',
      promptZh: '帮我接入 Telegram 机器人「my-bot」，Token：',
      promptEn: 'Connect Telegram bot "my-bot" with token ',
    },
    {
      labelZh: '接入 Slack Webhook',
      labelEn: 'Connect Slack',
      promptZh: '帮我接入 Slack 频道「#eng-ops」，Webhook：https://hooks.slack.com/services/',
      promptEn: 'Connect Slack channel "#eng-ops" with webhook https://hooks.slack.com/services/',
    },
  ],
  connection: [
    {
      labelZh: '一键体检全部连接',
      labelEn: 'Scan All Engines',
      promptZh: '一键扫描本机引擎和后端连接',
      promptEn: 'Scan local engines and backend health',
      autoRun: true,
    },
    {
      labelZh: '切换混合模式',
      labelEn: 'Hybrid Mode',
      promptZh: '切换到混合模式',
      promptEn: 'Switch to hybrid mode',
    },
    {
      labelZh: '切换纯本地模式',
      labelEn: 'Local-Only Mode',
      promptZh: '切换到纯本地离线模式',
      promptEn: 'Switch to local mode',
    },
    {
      labelZh: '连接远程 Boot 后端',
      labelEn: 'Connect Boot Server',
      promptZh: '连接远程后端 https://api.mate.vip',
      promptEn: 'Connect remote backend https://api.mate.vip',
    },
  ],
  models: [
    {
      labelZh: '扫描本机 Ollama / CLI',
      labelEn: 'Scan Local Models & CLIs',
      promptZh: '扫描本机模型与 CLI 引擎',
      promptEn: 'Scan local models and CLI harnesses',
      autoRun: true,
    },
    {
      labelZh: '接入 DeepSeek API',
      labelEn: 'Connect DeepSeek',
      promptZh: '接入 DeepSeek，Key：sk-',
      promptEn: 'Connect DeepSeek with key sk-',
    },
    {
      labelZh: '接入 OpenAI API',
      labelEn: 'Connect OpenAI',
      promptZh: '接入 OpenAI，Key：sk-',
      promptEn: 'Connect OpenAI with key sk-',
    },
    {
      labelZh: '接入 OpenRouter',
      labelEn: 'Connect OpenRouter',
      promptZh: '接入 OpenRouter，Key：sk-or-',
      promptEn: 'Connect OpenRouter with key sk-or-',
    },
  ],
  all: [
    {
      labelZh: '接入飞书机器人',
      labelEn: 'Connect Feishu Bot',
      promptZh: '帮我接入飞书机器人「研发群」Webhook https://open.feishu.cn/open-apis/bot/v2/hook/',
      promptEn: 'Connect Feishu bot "dev-group" webhook https://open.feishu.cn/open-apis/bot/v2/hook/',
    },
    {
      labelZh: '接入 DeepSeek',
      labelEn: 'Connect DeepSeek',
      promptZh: '接入 DeepSeek API Key sk-',
      promptEn: 'Connect DeepSeek API key sk-',
    },
    {
      labelZh: '一键扫描本机引擎',
      labelEn: 'Scan Local Engines',
      promptZh: '扫描本机引擎',
      promptEn: 'Scan local engines',
      autoRun: true,
    },
    {
      labelZh: '每天 9 点代码巡检',
      labelEn: 'Daily 9am Code Audit',
      promptZh: '每天早上9点巡检代码仓库并发简报',
      promptEn: 'Every day at 9am inspect repo status and summarize',
    },
  ],
  companions: [
    {
      labelZh: '架构顾问（Codex）',
      labelEn: 'Arch Advisor (Codex)',
      promptZh: '创建一个伙伴「架构顾问」，专注系统架构设计与性能边界审计，默认用 codex',
      promptEn: 'Create companion "Architecture Advisor" focused on modular architecture and performance using codex',
    },
    {
      labelZh: 'PR 审查员工（Kimi Code）',
      labelEn: 'PR Reviewer (Kimi Code)',
      promptZh: '招募一个数字员工「PR 审查员」，负责逐行审核 Git Diff 与单测覆盖，用 kimi-code',
      promptEn: 'Hire employee "PR Reviewer" focused on auditing git diffs and tests with kimi-code',
    },
    {
      labelZh: '技术研报搭档（Gemini CLI）',
      labelEn: 'Research Analyst (Gemini CLI)',
      promptZh: '创建一个伙伴「研报分析师」，擅长技术对比调研与结构化决策简报，用 gemini-cli',
      promptEn: 'Create companion "Research Analyst" for structured technical briefs with gemini-cli',
    },
    {
      labelZh: '全自动发布助手（OpenCode）',
      labelEn: 'Release Engineer (OpenCode)',
      promptZh: '新建员工「发布工程师」，负责构建回归与发布清单核验，用 opencode',
      promptEn: 'Create companion "Release Engineer" for build checks and release readiness using opencode',
    },
  ],
  tasks: [
    {
      labelZh: '对话新建研发任务',
      labelEn: 'Create Dev Task',
      promptZh: '新建任务「排查接口超时与连接池问题」，用 opencode 处理',
      promptEn: 'Create task "Investigate connection pool timeout" using opencode',
    },
    {
      labelZh: '设定长期重构目标',
      labelEn: 'Set Long-Horizon Goal',
      promptZh: '创建长期目标「完成多端流式渲染与端到端回归覆盖」，每 15 分钟巡检',
      promptEn: 'Create goal "Complete streaming E2E test coverage" every 15m',
    },
    {
      labelZh: '每天 9 点自动巡检',
      labelEn: 'Daily 9am Inspection',
      promptZh: '每天早上9点检查仓库健康与未处理 PR 并生成摘要',
      promptEn: 'Every day at 9am inspect repository health and open PRs',
    },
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
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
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
      ? isZh
        ? '直接粘贴飞书/钉钉/Slack Webhook，或说「帮我接入飞书研发群 https://...」'
        : 'Paste a Feishu/Slack/Discord webhook or describe your IM bot to connect...'
      : scope === 'connection'
        ? isZh
          ? '说一句话配置连接，如「连接后端 https://api.mate.vip」「切换混合模式」或「体检本机引擎」'
          : 'Describe connection change: "connect backend https://...", "hybrid mode", or "scan local"...'
        : scope === 'models'
          ? isZh
            ? '粘贴 API Key 或说「接入 DeepSeek sk-...」「扫描本机 Ollama / Magpie」'
            : 'Paste API key or say "connect DeepSeek sk-..." or "scan local Ollama"...'
          : scope === 'companions'
            ? isZh
              ? '用一句话创建伙伴或数字员工，如「创建一个伙伴『架构顾问』专注 Rust 审计，默认用 codex」'
              : 'Describe a companion to hire, e.g. "Create companion Arch Advisor for Rust using codex"...'
            : scope === 'tasks'
              ? isZh
                ? '用一句话新建任务、长期目标或定时巡检，如「新建任务『排查超时』用 opencode」'
                : 'Describe a task, goal, or schedule, e.g. "Create task Fix timeouts using opencode"...'
              : isZh
                ? '输入指令，如「创建伙伴…」「新建任务…」「接入飞书机器人」「扫描本机引擎」...'
                : 'Ask to hire companions, create tasks, connect IM bots, model APIs, or scan engines...';

  const defaultTitle =
    title ??
    (scope === 'im'
      ? isZh
        ? 'IM 连接智能体 · 一句话完成接入与测试'
        : 'Conversational IM Setup Agent'
      : scope === 'connection'
        ? isZh
          ? '智能连接管家 · 用对话代替繁琐配置'
          : 'Connection Concierge Agent'
        : scope === 'companions'
          ? isZh
            ? '对话式招募伙伴 / 数字员工'
            : 'Conversational Companion & Employee Creator'
          : scope === 'tasks'
            ? isZh
              ? '对话式新建任务 / 长期目标 / 自动化'
              : 'Conversational Task & Goal Creator'
            : isZh
              ? '对话配置与创建助手'
              : 'Conversational Setup & Creation Agent');

  const defaultSubtitle =
    subtitle ??
    (scope === 'im'
      ? isZh
        ? '粘贴任意平台 Webhook、AppID/Secret 或 Bot Token，自动识别平台、完成绑定并实时测通。'
        : 'Paste any webhook or token — platform detection, binding, and live probe happen in one step.'
      : scope === 'connection'
        ? isZh
          ? '无需逐项填写端口与地址；直接说出目标后端、切换模式或体检本机环境即可生效。'
          : 'Skip manual ports & inputs — switch modes, connect servers, or run diagnostics by conversation.'
        : scope === 'companions'
          ? isZh
            ? '直接描述员工姓名、专精职责与常用 CLI 引擎，自动生成系统指令并立刻出现在左侧伙伴栏。'
            : 'Describe name, role, and default CLI engine in plain language — ready to chat immediately.'
          : scope === 'tasks'
            ? isZh
              ? '用一句话描述你要追踪的研发任务、周期目标或定时巡检，自动生成结构化任务卡片。'
              : 'Turn plain prompts into tracked tasks, long-horizon goals, or scheduled automations.'
            : isZh
              ? '通过自然语言自动识别意图、预览参数，一键完成创建、测试与保存。'
              : 'Parse intent automatically, preview extracted parameters, and execute with live verification.');

  const runExecute = async (targetPlan: SetupDraftPlan, edits: Record<string, string>) => {
    setExecuting(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const execRes = await executeSetupPlan(targetPlan, edits);
      setResult(execRes);
      onCompleted?.(execRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isZh ? '执行连接操作失败' : 'Execution failed');
    } finally {
      setExecuting(false);
    }
  };

  const handleAnalyze = async (rawOverride?: string, autoRunIfReady = false) => {
    const raw = (rawOverride ?? input).trim();
    if (!raw) return;
    setErrorMsg(null);
    setResult(null);
    const parsed = parseSetupIntent(raw, scope, catalogProviders);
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
            aria-label="Reset concierge"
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
          aria-label={isZh ? '智能识别并执行' : 'Analyze setup intent'}
        >
          {executing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
        </button>
      </form>

      {/* Quick Conversational Prompt Pills */}
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((item) => {
          const label = isZh ? item.labelZh : item.labelEn;
          const prompt = isZh ? item.promptZh : item.promptEn;
          return (
            <button
              key={label}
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
                {isZh ? plan.titleZh : plan.title}
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {isZh ? plan.summaryZh : plan.summary}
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
                  <span>{isZh ? '获取 API Key' : 'Get API Key'}</span>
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
                      {isZh ? field.labelZh : field.label}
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
                          aria-label="Toggle visibility"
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

          {(plan.missingHintZh || plan.missingHint) && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-600 dark:text-amber-300">
              {isZh ? plan.missingHintZh : plan.missingHint}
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
                {isZh ? '取消' : 'Cancel'}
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
                    ? isZh
                      ? '正在创建并校验...'
                      : 'Running...'
                    : plan.kind === 'bot_create' ||
                        plan.kind === 'task_create' ||
                        plan.kind === 'goal_create' ||
                        plan.kind === 'schedule_create'
                      ? isZh
                        ? '确认并立即创建'
                        : 'Confirm & Create'
                      : isZh
                        ? '确认并立即测试连接'
                        : 'Confirm & Test Connection'}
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
            <span>{isZh ? result.messageZh : result.message}</span>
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
                  <span>{isZh ? `立即与「${result.createdBot.name}」对话` : `Chat with ${result.createdBot.name}`}</span>
                </UiButton>
              )}
              {result.createdSessionId && onOpenSession && (
                <UiButton
                  variant="primary"
                  size="sm"
                  onClick={() => onOpenSession(result.createdSessionId!)}
                >
                  <span>{isZh ? '打开任务工作区' : 'Open Task'}</span>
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
