import { apiRequest, probeBackendHealth } from './api';
import {
  normalizeEndpointUrl,
  saveConnectionConfig,
  type ConnectionConfig,
  type ExecutionMode,
} from './connection';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  probeProviderDualPlane,
} from './localRuntime';

export type SetupScope = 'all' | 'im' | 'connection' | 'models';

export type SetupActionKind =
  | 'im_bind'
  | 'provider_connect'
  | 'backend_connect'
  | 'local_scan'
  | 'schedule_create'
  | 'help';

export interface SetupParsedField {
  key: string;
  label: string;
  labelZh: string;
  value: string;
  masked?: boolean;
  editable?: boolean;
  placeholder?: string;
}

export interface SetupDraftPlan {
  id: string;
  kind: SetupActionKind;
  title: string;
  titleZh: string;
  summary: string;
  summaryZh: string;
  fields: SetupParsedField[];
  payload: Record<string, string>;
  missingHint?: string;
  missingHintZh?: string;
  autoExecutable?: boolean;
}

export interface SetupExecutionResult {
  ok: boolean;
  kind: SetupActionKind;
  message: string;
  messageZh: string;
  details?: string[];
  createdId?: string;
}

interface ProviderPresetSpec {
  id: string;
  name: string;
  baseUrl: string;
  protocol: string;
  defaultModel: string;
  keywords: RegExp;
}

const PROVIDER_PRESETS: ProviderPresetSpec[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    protocol: 'openai-chat',
    defaultModel: 'deepseek-chat',
    keywords: /deepseek|深度求索/i,
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    protocol: 'anthropic-messages',
    defaultModel: 'claude-sonnet-4-20250514',
    keywords: /anthropic|claude|\bsk-ant-/i,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'openai-chat',
    defaultModel: 'openai/gpt-4o-mini',
    keywords: /openrouter|\bsk-or-/i,
  },
  {
    id: 'google-gemini-api',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    protocol: 'openai-chat',
    defaultModel: 'gemini-2.5-flash',
    keywords: /gemini|google\s*ai|\bAIza[A-Za-z0-9_-]{12,}/i,
  },
  {
    id: 'magpie',
    name: 'Magpie',
    baseUrl: 'http://127.0.0.1:3425/v1',
    protocol: 'openai-chat',
    defaultModel: 'auto',
    keywords: /magpie|:3425/i,
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    protocol: 'openai-chat',
    defaultModel: 'deepseek-r1:7b',
    keywords: /ollama|:11434/i,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'openai-chat',
    defaultModel: 'gpt-4o',
    keywords: /openai|chatgpt|\bsk-proj-|\bsk-[A-Za-z0-9]{16,}/i,
  },
];

function shortHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 4);
}

function extractFirstUrl(text: string): string {
  const m = text.match(/https?:\/\/[^\s"'<>，。；、]+/i);
  return m ? m[0].replace(/[),.;!?]+$/, '') : '';
}

function extractQuotedName(text: string): string {
  const m = text.match(/[「“"'`]([^」”"'`\n]{1,40})[」”"'`]/);
  return m ? m[1].trim() : '';
}

function detectImPlatform(lower: string, raw: string): string | null {
  if (/open\.feishu\.cn|open\.larksuite\.com|\bcli_[a-zA-Z0-9]+|飞书|feishu|lark/i.test(raw)) {
    return 'feishu';
  }
  if (/oapi\.dingtalk\.com|钉钉|dingtalk/i.test(raw)) {
    return 'dingtalk';
  }
  if (/qyapi\.weixin\.qq\.com|企微|企业微信|wecom/i.test(raw)) {
    return 'wecom';
  }
  if (/hooks\.slack\.com|\bxox[bp]-[A-Za-z0-9-]+|\bxapp-[A-Za-z0-9-]+|\bslack\b/i.test(raw)) {
    return 'slack';
  }
  if (/\b\d{6,12}:[A-Za-z0-9_-]{20,}\b|telegram|电报|\btg\b/i.test(raw)) {
    return 'telegram';
  }
  if (/discord\.com\/api\/webhooks|discord/i.test(lower)) {
    return 'discord';
  }
  if (/个人微信|微信|ilink|wechat/i.test(raw)) {
    return 'ilink';
  }
  return null;
}

function extractImCredentials(text: string, platform: string): string {
  const url = extractFirstUrl(text);
  if (url && !/https?:\/\/127\.0\.0\.1|https?:\/\/localhost/i.test(url)) {
    return url;
  }
  const tgMatch = text.match(/\b\d{6,12}:[A-Za-z0-9_-]{20,}\b/);
  if (tgMatch) return tgMatch[0];

  const slackMatch = text.match(/\bxox[bp]-[A-Za-z0-9-]{10,}\b/);
  if (slackMatch) return slackMatch[0];

  const jsonMatch = text.match(/\{[^{}]*"appId"[^{}]*\}/);
  if (jsonMatch) return jsonMatch[0];

  const appIdMatch = text.match(/\bcli_[a-zA-Z0-9]{8,}\b/);
  const secretMatch = text.match(/(?:secret|密钥|token|key)\s*[:：=\s]\s*([A-Za-z0-9_.-]{8,})/i);
  if (appIdMatch && secretMatch) {
    return JSON.stringify({ appId: appIdMatch[0], appSecret: secretMatch[1] });
  }
  if (secretMatch && (platform === 'telegram' || platform === 'slack' || platform === 'feishu')) {
    return secretMatch[1];
  }
  return '';
}

function extractImChannelName(text: string, platform: string, credentials: string): string {
  const quoted = extractQuotedName(text);
  if (quoted && !/^https?:\/\//i.test(quoted) && quoted !== credentials) {
    return quoted;
  }
  const labeled = text.match(
    /(?:群名|群聊|频道|通道|channel|chat|group|bot)\s*[:：=\s]\s*([^\s,，。;；]{1,36})/i,
  );
  if (labeled && !/^https?:\/\//i.test(labeled[1])) {
    return labeled[1];
  }
  const ocMatch = text.match(/\b(oc_[a-zA-Z0-9]+|@[a-zA-Z0-9_.-]+|#[a-zA-Z0-9_.-]+)\b/);
  if (ocMatch) return ocMatch[1];

  return credentials ? `${platform}-${shortHash(credentials)}` : `${platform}-bot`;
}

function extractApiKey(text: string): string {
  const skMatch = text.match(/\bsk-[A-Za-z0-9_-]{12,}\b/);
  if (skMatch) return skMatch[0];
  const googleMatch = text.match(/\bAIza[A-Za-z0-9_-]{16,}\b/);
  if (googleMatch) return googleMatch[0];
  const labeled = text.match(/(?:api[_\s-]*key|token|key|密钥)\s*[:：=\s]\s*([A-Za-z0-9_.-]{10,})/i);
  return labeled ? labeled[1] : '';
}

function parseSimpleSchedule(text: string): {
  name: string;
  cronExpr: string;
  promptOrCommand: string;
} {
  let cronExpr = '0 9 * * *';
  const minMatch = text.match(/每\s*(\d{1,2})\s*分钟|every\s+(\d{1,2})\s*min/i);
  if (minMatch) {
    const step = Math.max(1, Math.min(59, Number(minMatch[1] || minMatch[2])));
    cronExpr = `*/${step} * * * *`;
  } else if (/每小时|hourly|every\s+hour/i.test(text)) {
    cronExpr = '0 * * * *';
  } else {
    const hourMatch = text.match(/(\d{1,2})\s*[点时:：]/);
    let hour = hourMatch ? Math.min(23, Math.max(0, Number(hourMatch[1]))) : 9;
    if (/晚上|下午|pm/i.test(text) && hour < 12) {
      hour += 12;
    }
    if (/工作日|weekday/i.test(text)) {
      cronExpr = `0 ${hour} * * 1-5`;
    } else if (/每周|weekly/i.test(text)) {
      cronExpr = `0 ${hour} * * 1`;
    } else {
      cronExpr = `0 ${hour} * * *`;
    }
  }

  const cleanPrompt = text
    .replace(/^\/connect\s+/i, '')
    .replace(/^(?:帮我|请|新建|创建|设置)(?:一个)?/i, '')
    .trim();

  const shortName =
    cleanPrompt.length > 26 ? `${cleanPrompt.slice(0, 26).trim()}…` : cleanPrompt || 'Conversational Automation';

  return {
    name: shortName,
    cronExpr,
    promptOrCommand: cleanPrompt || text.trim(),
  };
}

export function isConversationalSetupPrompt(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  if (/^\/connect\b/i.test(text)) return true;

  // Known direct webhook or API key pasted with setup intent
  if (
    /https:\/\/(?:open\.feishu\.cn|open\.larksuite\.com|oapi\.dingtalk\.com|qyapi\.weixin\.qq\.com|hooks\.slack\.com|discord\.com\/api\/webhooks)/i.test(
      text,
    )
  ) {
    return true;
  }

  const hasActionVerb =
    /(接入|绑定|连接|配置|切换|扫描|探测|体检|连到|连上|setup|connect|bind|configure|switch|probe|scan)/i.test(
      text,
    );
  if (!hasActionVerb) return false;

  const hasConcreteTarget =
    /(飞书|钉钉|企微|企业微信|slack|telegram|discord|个人微信|ilink|deepseek|openai|anthropic|openrouter|magpie|ollama|远程后端|后端地址|纯本地|混合模式|仅后端|本机引擎|本地模型|bot|webhook|api\s*key)/i.test(
      text,
    );
  const isConceptualQuestion = /(怎么|如何|什么是|解释|原理|对比|why|how does|explain)/i.test(text);

  return hasConcreteTarget && !isConceptualQuestion;
}

export function parseSetupIntent(rawInput: string, scope: SetupScope = 'all'): SetupDraftPlan {
  const text = rawInput.replace(/^\/connect\s*/i, '').trim();
  const lower = text.toLowerCase();
  const id = `setup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // 1. Diagnostics / Local Scan
  if (
    /(扫描|探测|体检|健康检查|诊断|查看连接|本机引擎|本地模型|scan|probe|diagnose|health\s*check)/i.test(
      text,
    ) &&
    !/https?:\/\/(?!127\.0\.0\.1|localhost)/i.test(text) &&
    !/sk-/i.test(text)
  ) {
    return {
      id,
      kind: 'local_scan',
      title: 'Inspect Runtime & Local Engines',
      titleZh: '一键扫描控制面、Rust 引擎与本机模型',
      summary: 'Probe Java Control Plane, 4 local Rust services, installed CLIs, and local LLMs.',
      summaryZh: '将实时探测远程后端、Rust 4 端口引擎、本机 CLI（Codex/Gemini/OpenCode）与 Ollama/Magpie。',
      fields: [],
      payload: {},
      autoExecutable: true,
    };
  }

  // 2. Backend URL / Execution Mode Switch
  const url = extractFirstUrl(text);
  const imPlatform = detectImPlatform(lower, text);
  const looksLikeBackendUrl =
    Boolean(url) &&
    !imPlatform &&
    !/\/v1\b/i.test(url) &&
    /(后端|服务器|boot|control\s*plane|backend|server|18080|mate\.vip)/i.test(text);

  if (
    looksLikeBackendUrl ||
    (/(纯本地|本地模式|仅后端|云端模式|混合模式|默认后端|同源|local\s*mode|backend\s*mode|hybrid\s*mode|远程后端)/i.test(
      text,
    ) &&
      scope !== 'im')
  ) {
    let mode: ExecutionMode | '' = '';
    if (/纯本地|本地模式|local\s*mode/i.test(text)) mode = 'local';
    else if (/仅后端|云端模式|backend\s*mode/i.test(text)) mode = 'backend';
    else if (/混合模式|hybrid/i.test(text)) mode = 'hybrid';

    const backendUrl = /默认后端|同源|same-origin/i.test(text)
      ? ''
      : url
        ? normalizeEndpointUrl(url)
        : '';

    const modeLabel = mode
      ? mode === 'hybrid'
        ? '混合模式 (Hybrid)'
        : mode === 'backend'
          ? '仅远程后端 (Backend)'
          : '纯本地离线 (Local)'
      : '保持当前模式';

    return {
      id,
      kind: 'backend_connect',
      title: 'Configure Backend & Execution Mode',
      titleZh: '连接后端并切换运行模式',
      summary: 'Update active Java Control Plane URL and execution routing mode.',
      summaryZh: '将更新控制面后端连接地址与混合/本地执行策略，并立即探测延迟。',
      fields: [
        ...(mode
          ? [
              {
                key: 'mode',
                label: 'Execution Mode',
                labelZh: '运行模式',
                value: mode,
                editable: true,
              },
            ]
          : []),
        {
          key: 'backendUrl',
          label: 'Backend URL (empty = proxy)',
          labelZh: '控制面地址（留空使用同源代理）',
          value: backendUrl,
          editable: true,
          placeholder: 'https://api.mate.vip or http://127.0.0.1:18080',
        },
        ...(backendUrl
          ? [
              {
                key: 'serverName',
                label: 'Profile Name',
                labelZh: '服务器备注名',
                value: extractQuotedName(text) || new URL(backendUrl).host,
                editable: true,
              },
            ]
          : []),
      ],
      payload: {
        mode,
        backendUrl,
        serverName: backendUrl
          ? extractQuotedName(text) || (() => {
              try {
                return new URL(backendUrl).host;
              } catch {
                return 'Custom Server';
              }
            })()
          : '',
      },
      missingHint: !backendUrl && !mode ? 'Provide a backend URL such as https://api.mate.vip' : undefined,
      missingHintZh:
        !backendUrl && !mode
          ? `将应用：${modeLabel}（可在下方补充远程后端 URL）`
          : undefined,
    };
  }

  // 3. IM Channel Binding
  if (imPlatform && scope !== 'models') {
    const credentials = extractImCredentials(text, imPlatform);
    const externalChannelId = extractImChannelName(text, imPlatform, credentials);
    return {
      id,
      kind: 'im_bind',
      title: `Connect ${imPlatform.toUpperCase()} Bot`,
      titleZh: `接入 ${imPlatform.toUpperCase()} 机器人渠道`,
      summary: `Create ${imPlatform} binding "${externalChannelId}" and immediately verify connectivity.`,
      summaryZh: `将创建「${externalChannelId}」渠道绑定，并立即执行连通性测试。`,
      fields: [
        {
          key: 'platform',
          label: 'Platform',
          labelZh: 'IM 平台',
          value: imPlatform,
          editable: true,
        },
        {
          key: 'externalChannelId',
          label: 'Channel / Group Name',
          labelZh: '频道 / 群聊名称或 ID',
          value: externalChannelId,
          editable: true,
        },
        {
          key: 'credentials',
          label: 'Webhook / Bot Token',
          labelZh: 'Webhook 地址或 Bot Token（留空则为沙盒模拟）',
          value: credentials,
          masked: Boolean(credentials && !credentials.startsWith('http')),
          editable: true,
          placeholder:
            imPlatform === 'feishu'
              ? 'https://open.feishu.cn/open-apis/bot/v2/hook/...'
              : 'Token or webhook URL',
        },
      ],
      payload: {
        platform: imPlatform,
        externalChannelId,
        credentials,
      },
    };
  }

  // 4. Model Provider Connection
  const matchedProvider = PROVIDER_PRESETS.find((p) => p.keywords.test(text));
  const apiKey = extractApiKey(text);
  if (
    matchedProvider ||
    (apiKey && scope !== 'im') ||
    (url && /\/v1|api|llm|model/i.test(text) && scope !== 'im')
  ) {
    const name = matchedProvider?.name ?? extractQuotedName(text) ?? 'Custom Provider';
    const baseUrl = normalizeEndpointUrl(
      url || matchedProvider?.baseUrl || 'https://api.openai.com/v1',
    );
    const protocolType = matchedProvider?.protocol ?? 'openai-chat';
    const defaultModel = matchedProvider?.defaultModel ?? 'gpt-4o-mini';

    return {
      id,
      kind: 'provider_connect',
      title: `Connect ${name} Provider`,
      titleZh: `接入模型供应商 · ${name}`,
      summary: `Probe ${baseUrl} and save provider credentials securely.`,
      summaryZh: `将实时探测 ${baseUrl} 的可用模型，并加密保存凭据到模型池。`,
      fields: [
        {
          key: 'name',
          label: 'Provider Name',
          labelZh: '供应商名称',
          value: name,
          editable: true,
        },
        {
          key: 'baseUrl',
          label: 'Base URL',
          labelZh: '接口地址',
          value: baseUrl,
          editable: true,
        },
        {
          key: 'apiKey',
          label: 'API Key',
          labelZh: 'API Key（本地 Ollama/Magpie 可留空）',
          value: apiKey,
          masked: true,
          editable: true,
          placeholder: 'sk-...',
        },
        {
          key: 'defaultModel',
          label: 'Default Model',
          labelZh: '默认模型 ID',
          value: defaultModel,
          editable: true,
        },
      ],
      payload: {
        name,
        baseUrl,
        apiKey,
        protocolType,
        defaultModel,
      },
      missingHint:
        !apiKey && !baseUrl.includes('127.0.0.1')
          ? 'Paste your API key below before confirming.'
          : undefined,
      missingHintZh:
        !apiKey && !baseUrl.includes('127.0.0.1')
          ? '尚未检测到 API Key，请在下方填入或直接确认以保存模板。'
          : undefined,
    };
  }

  // 5. Automation Schedule Creation
  if (
    /(每天|每小时|每周|工作日|定时|自动化|cron|every\s+\d+|hourly|daily|weekday)/i.test(text) &&
    scope === 'all'
  ) {
    const parsed = parseSimpleSchedule(text);
    return {
      id,
      kind: 'schedule_create',
      title: 'Create Automation Schedule',
      titleZh: '创建对话式定时自动化任务',
      summary: `Schedule "${parsed.name}" with cron "${parsed.cronExpr}".`,
      summaryZh: `将按 Cron「${parsed.cronExpr}」自动唤醒智能体执行此任务。`,
      fields: [
        {
          key: 'name',
          label: 'Task Name',
          labelZh: '任务名称',
          value: parsed.name,
          editable: true,
        },
        {
          key: 'cronExpr',
          label: 'Cron Expression',
          labelZh: '触发频率 (Cron)',
          value: parsed.cronExpr,
          editable: true,
        },
        {
          key: 'promptOrCommand',
          label: 'Agent Prompt',
          labelZh: '执行指令',
          value: parsed.promptOrCommand,
          editable: true,
        },
      ],
      payload: {
        name: parsed.name,
        cronExpr: parsed.cronExpr,
        promptOrCommand: parsed.promptOrCommand,
      },
    };
  }

  // 6. Help fallback
  return {
    id,
    kind: 'help',
    title: 'Conversational Setup Concierge',
    titleZh: '可用一句话直接告诉我要连接什么',
    summary:
      'Try pasting a Feishu/Slack/Discord webhook, an OpenAI/DeepSeek API key, a Boot server URL, or ask to scan local engines.',
    summaryZh:
      '例如：「帮我接入飞书机器人 https://open.feishu.cn/...」、「连接 DeepSeek sk-...」、「连接后端 https://api.mate.vip」或「扫描本机引擎」。',
    fields: [],
    payload: {},
  };
}

export async function executeSetupPlan(
  plan: SetupDraftPlan,
  editedValues: Record<string, string> = {},
): Promise<SetupExecutionResult> {
  const merged = { ...plan.payload, ...editedValues };

  if (plan.kind === 'im_bind') {
    const platform = (merged.platform || 'feishu').trim().toLowerCase();
    const externalChannelId = (merged.externalChannelId || `${platform}-bot`).trim();
    const credentials = (merged.credentials || '').trim();

    const created = await apiRequest<{
      id: string;
      platform: string;
      externalChannelId: string;
    }>('/api/v1/im/bindings', {
      method: 'POST',
      body: JSON.stringify({
        platform,
        externalChannelId,
        credentials: credentials || undefined,
      }),
    });

    const testRes = await apiRequest<{ ok: boolean; mode: string; detail: string }>(
      `/api/v1/im/bindings/${created.id}/test`,
      { method: 'POST' },
    );

    return {
      ok: testRes.ok,
      kind: 'im_bind',
      createdId: created.id,
      message: `Bound ${created.platform} channel "${created.externalChannelId}" (${testRes.mode}: ${testRes.detail}).`,
      messageZh: `已绑定 ${created.platform}「${created.externalChannelId}」，实时测试 [${testRes.mode}] ${testRes.ok ? '通过' : '警告'}: ${testRes.detail}`,
      details: [
        `Platform: ${created.platform}`,
        `Channel: ${created.externalChannelId}`,
        `Test [${testRes.mode}]: ${testRes.detail}`,
      ],
    };
  }

  if (plan.kind === 'provider_connect') {
    const name = (merged.name || 'Custom Provider').trim();
    const baseUrl = normalizeEndpointUrl(merged.baseUrl || 'https://api.openai.com/v1');
    const apiKey = (merged.apiKey || '').trim();
    const protocolType = (merged.protocolType || 'openai-chat').trim();
    const defaultModel = (merged.defaultModel || 'gpt-4o-mini').trim();

    let probeNote = '';
    let discoveredIds: string[] = [];
    try {
      const { result, plane } = await probeProviderDualPlane({
        baseUrl,
        apiKey,
        protocol: protocolType,
      });
      discoveredIds = result.models.slice(0, 12).map((m) => m.id);
      probeNote = result.reachable
        ? `${plane} probe OK (${result.modelsCount} models)`
        : `probe status ${result.statusCode ?? 'unreachable'}`;
    } catch (err) {
      probeNote = err instanceof Error ? err.message : 'probe skipped';
    }

    const modelsList =
      discoveredIds.length > 0
        ? discoveredIds.map((id) => ({ id, contextWindow: 128000 }))
        : [{ id: defaultModel, contextWindow: 128000 }];

    const saved = await apiRequest<{ id: string; name: string }>('/api/v1/models/providers', {
      method: 'POST',
      body: JSON.stringify({
        name,
        protocolType,
        baseUrl,
        apiKey: apiKey || undefined,
        modelsJson: JSON.stringify(modelsList),
        shareEnabled: false,
        enabled: true,
      }),
    });

    return {
      ok: true,
      kind: 'provider_connect',
      createdId: saved.id,
      message: `Connected provider "${saved.name}" (${probeNote}).`,
      messageZh: `已接入模型供应商「${saved.name}」(${probeNote})。`,
      details: [`Endpoint: ${baseUrl}`, `Protocol: ${protocolType}`, `Probe: ${probeNote}`],
    };
  }

  if (plan.kind === 'backend_connect') {
    const modeInput = (merged.mode || '').trim() as ExecutionMode | '';
    const hasUrlEdit = Object.prototype.hasOwnProperty.call(editedValues, 'backendUrl') || Boolean(merged.backendUrl);
    const backendUrl = hasUrlEdit ? normalizeEndpointUrl(merged.backendUrl || '') : undefined;

    const patch: Partial<ConnectionConfig> = {};
    if (modeInput === 'hybrid' || modeInput === 'backend' || modeInput === 'local') {
      patch.mode = modeInput;
    }
    if (backendUrl !== undefined) {
      patch.backendUrl = backendUrl;
    }

    let probeSummary = '';
    if (backendUrl) {
      const probe = await probeBackendHealth(backendUrl);
      probeSummary = probe.ok
        ? `Online · ${probe.latencyMs} ms (${probe.deploymentMode || 'backend'})`
        : `Unreachable (${probe.error || 'offline'})`;
    } else if (backendUrl === '') {
      const probe = await probeBackendHealth('');
      probeSummary = probe.ok ? `Same-Origin Online · ${probe.latencyMs} ms` : 'Proxy offline';
    }

    const updated = saveConnectionConfig(patch);
    if (backendUrl && !updated.servers.some((s) => normalizeEndpointUrl(s.url) === backendUrl)) {
      const nextServers = [
        ...updated.servers,
        {
          id: `srv_${Date.now()}`,
          name: (merged.serverName || backendUrl).trim(),
          url: backendUrl,
          builtIn: false,
        },
      ];
      saveConnectionConfig({ servers: nextServers });
    }

    return {
      ok: true,
      kind: 'backend_connect',
      message: `Updated connection mode (${updated.mode})${probeSummary ? ` · ${probeSummary}` : ''}.`,
      messageZh: `已更新连接配置：运行模式 ${updated.mode}${probeSummary ? ` · ${probeSummary}` : ''}`,
      details: [
        `Mode: ${updated.mode}`,
        `Backend: ${updated.backendUrl || '/api (proxy)'}`,
        ...(probeSummary ? [`Health: ${probeSummary}`] : []),
      ],
    };
  }

  if (plan.kind === 'local_scan') {
    const [bHealth, lProbe, lModels] = await Promise.all([
      probeBackendHealth(),
      probeLocalServices(),
      discoverLocalModelsDualPlane().catch(() => ({ plane: 'local' as const, report: { endpoints: [], models: [] } })),
    ]);

    const servicesOnline = lProbe.services.filter((s) => s.ok).length;
    const availClis = lProbe.harnesses
      .filter((h) => h.available)
      .map((h) => `${h.displayName || h.binary}${h.version ? ` ${h.version}` : ''}`);
    const reachableLlms = lModels.report.endpoints
      .filter((e) => e.reachable)
      .map((e) => `${e.runtime.toUpperCase()} (${e.modelCount})`);

    const details = [
      `Java Control Plane: ${bHealth.ok ? `Online · ${bHealth.latencyMs} ms (${bHealth.deploymentMode || 'backend'})` : `Offline (${bHealth.error || 'unreachable'})`}`,
      `Rust Local Services: ${servicesOnline}/${lProbe.services.length} online`,
      `Local CLIs: ${availClis.length > 0 ? availClis.join(', ') : 'None detected'}`,
      `Local LLM Runtimes: ${reachableLlms.length > 0 ? reachableLlms.join(', ') : 'None detected'}`,
    ];

    return {
      ok: bHealth.ok || servicesOnline > 0,
      kind: 'local_scan',
      message: `Diagnostics complete: Backend ${bHealth.ok ? 'OK' : 'Offline'}, Rust ${servicesOnline}/4, ${availClis.length} CLI(s), ${lModels.report.models.length} local model(s).`,
      messageZh: `连接体检完成：后端${bHealth.ok ? `在线 (${bHealth.latencyMs}ms)` : '离线'} · Rust ${servicesOnline}/4 · 已就绪 CLI ${availClis.length} 个 · 本地模型 ${lModels.report.models.length} 个`,
      details,
    };
  }

  if (plan.kind === 'schedule_create') {
    const created = await apiRequest<{ id: string; name: string; cronExpr: string }>(
      '/api/v1/schedules',
      {
        method: 'POST',
        body: JSON.stringify({
          name: (merged.name || 'Agent Automation').trim(),
          cronExpr: (merged.cronExpr || '0 9 * * *').trim(),
          agentKind: 'codex',
          executionMode: 'agent',
          workspaceKind: 'local',
          workingDir: '.',
          promptOrCommand: (merged.promptOrCommand || 'Inspect project status').trim(),
          notifyConfigJson: '{}',
        }),
      },
    );

    return {
      ok: true,
      kind: 'schedule_create',
      createdId: created.id,
      message: `Created schedule "${created.name}" (${created.cronExpr}).`,
      messageZh: `已创建定时自动化任务「${created.name}」(${created.cronExpr})。`,
      details: [`Cron: ${created.cronExpr}`, `ID: ${created.id}`],
    };
  }

  return {
    ok: false,
    kind: 'help',
    message: plan.summary,
    messageZh: plan.summaryZh,
  };
}
