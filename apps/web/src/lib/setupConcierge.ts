import { apiRequest, probeBackendHealth } from './api';
import type { ProviderDescriptor } from '../features/models/types';
import { translate } from '../i18n/translate';
import { PROVIDER_PRESETS } from './setupConciergePresets';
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
import {
  executeCompanionControlPlan,
  isCompanionControlKind,
  isCompanionControlPrompt,
} from './companionControl';

const LOCALE_STORAGE_KEY = 'mateone.locale';

function resolveConciergeLocale(explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  }
  if (typeof document !== 'undefined' && document.documentElement.lang) {
    return document.documentElement.lang;
  }
  return 'zh-CN';
}

export type SetupScope = 'all' | 'im' | 'connection' | 'models' | 'companions' | 'tasks';

export type SetupActionKind =
  | 'im_bind'
  | 'provider_connect'
  | 'backend_connect'
  | 'local_scan'
  | 'schedule_create'
  | 'bot_create'
  | 'bot_list'
  | 'bot_update'
  | 'bot_toggle_status'
  | 'bot_memory_add'
  | 'bot_delete'
  | 'goal_create'
  | 'task_create'
  | 'help';

export interface SetupParsedField {
  key: string;
  label: string;
  value: string;
  masked?: boolean;
  editable?: boolean;
  placeholder?: string;
}

export interface SetupDraftPlan {
  id: string;
  kind: SetupActionKind;
  title: string;
  summary: string;
  setupUrl?: string | null;
  fields: SetupParsedField[];
  payload: Record<string, string>;
  missingHint?: string;
  autoExecutable?: boolean;
  destructive?: boolean;
  confirmFieldKey?: string;
  expectedConfirmValue?: string;
}

export interface CreatedCompanionSummary {
  id: string;
  name: string;
  rolePrompt: string | null;
  defaultHarness: string;
  defaultModel: string | null;
  updatedAt: number;
}

export interface SetupExecutionResult {
  ok: boolean;
  kind: SetupActionKind;
  message: string;
  details?: string[];
  createdId?: string;
  createdBot?: CreatedCompanionSummary;
  createdSessionId?: string;
}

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
  const m = text.match(/[「“"'`]([^」”"'`\n]{1,80})[」”"'`]/);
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
    return 'wechat';
  }
  if (/imessage|messages\.app|applescript|\+\d{7,}/i.test(raw)) {
    return 'imessage';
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
  const secretMatch = text.match(
    /(?:secret|密钥|token|key|トークン|clave|토큰)\s*[:：=\s]\s*([A-Za-z0-9_.-]{8,})/i,
  );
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
    /(?:群名|群聊|频道|通道|チャネル|グループ|ボット|canal|grupo|채널|그룹|봇|channel|chat|group|bot)\s*[:：=\s]\s*([^\s,，。;；]{1,36})/i,
  );
  if (labeled && !/^https?:\/\//i.test(labeled[1])) {
    return labeled[1];
  }
  const ocMatch = text.match(/\b(oc_[a-zA-Z0-9]+|@[a-zA-Z0-9_.-]+|#[a-zA-Z0-9_.-]+)\b/);
  if (ocMatch) return ocMatch[1];

  return credentials ? `${platform}-${shortHash(credentials)}` : `${platform}-bot`;
}

function extractApiKey(text: string): string {
  const prefixed = text.match(/\b(?:sk|gsk|xai|hf)_[A-Za-z0-9_-]{10,}\b|\b(?:sk|xai)-[A-Za-z0-9_-]{12,}\b|\bAIza[A-Za-z0-9_-]{16,}\b/);
  if (prefixed) return prefixed[0];
  const labeled = text.match(/(?:api[_\s-]*key|token|key|密钥|キー|clave|키)\s*[:：=\s]\s*([A-Za-z0-9_.-]{10,})/i);
  return labeled ? labeled[1] : '';
}

function parseSimpleSchedule(text: string): {
  name: string;
  cronExpr: string;
  promptOrCommand: string;
} {
  let cronExpr = '0 9 * * *';
  const minMatch = text.match(
    /每\s*(\d{1,2})\s*分钟|every\s+(\d{1,2})\s*min|(\d{1,2})\s*分ごと|cada\s+(\d{1,2})\s*m|(\d{1,2})\s*분마다/i,
  );
  if (minMatch) {
    const rawStep = minMatch[1] || minMatch[2] || minMatch[3] || minMatch[4] || minMatch[5];
    const step = Math.max(1, Math.min(59, Number(rawStep)));
    cronExpr = `*/${step} * * * *`;
  } else if (/每小时|hourly|every\s+hour|毎時|cada\s+hora|매시간/i.test(text)) {
    cronExpr = '0 * * * *';
  } else {
    const hourMatch = text.match(/(\d{1,2})\s*(?:[点时時시:：]|am\b|pm\b|h\b)/i);
    let hour = hourMatch ? Math.min(23, Math.max(0, Number(hourMatch[1]))) : 9;
    if (/晚上|下午|午後|pm|tarde|오후/i.test(text) && hour < 12) {
      hour += 12;
    }
    if (/工作日|weekday|平日|entre\s+semana|d[ií]as\s+laborables|평일/i.test(text)) {
      cronExpr = `0 ${hour} * * 1-5`;
    } else if (/每周|weekly|毎週|cada\s+semana|semanal|매주/i.test(text)) {
      cronExpr = `0 ${hour} * * 1`;
    } else {
      cronExpr = `0 ${hour} * * *`;
    }
  }

  const cleanPrompt = text
    .replace(/^\/connect\s+/i, '')
    .replace(/^(?:帮我|请|新建|创建|设置|作成|追加|設定|crear|añadir|programar|생성|추가|설정)(?:一个)?/i, '')
    .trim();

  const shortName =
    cleanPrompt.length > 26 ? `${cleanPrompt.slice(0, 26).trim()}…` : cleanPrompt || 'Conversational Automation';

  return {
    name: shortName,
    cronExpr,
    promptOrCommand: cleanPrompt || text.trim(),
  };
}

function detectHarnessKind(text: string): string {
  const lower = text.toLowerCase();
  if (/kimi[\s_-]*code|\bkimi\b/.test(lower)) return 'kimi-code';
  if (/deepseek[\s_-]*harness|\bdsh\b/.test(lower)) return 'deepseek-harness';
  if (/opencode/.test(lower)) return 'opencode';
  if (/gemini[\s_-]*cli|\bgemini\b/.test(lower)) return 'gemini-cli';
  if (/qoder/.test(lower)) return 'qoder';
  if (/qwen[\s_-]*code|\bqwen\b/.test(lower)) return 'qwen-code';
  if (/cursor[\s_-]*agent|\bcursor\b/.test(lower)) return 'cursor-agent';
  if (/codebuddy|\bcbc\b/.test(lower)) return 'codebuddy';
  if (/workbuddy|\bwb\b/.test(lower)) return 'workbuddy';
  if (/taiyi|太一工作|太一/.test(lower)) return 'taiyi';
  if (/iflow/.test(lower)) return 'iflow';
  if (/trae/.test(lower)) return 'trae';
  if (/claude[\s_-]*code|\bclaude\b/.test(lower)) return 'claude-code';
  if (/codex/.test(lower)) return 'codex';
  if (/\bpi\b/.test(lower)) return 'pi';
  if (/agentscope/.test(lower)) return 'agentscope';
  return 'codex';
}

function parseCompanionDraft(raw: string): {
  name: string;
  rolePrompt: string;
  systemInstructions: string;
  defaultHarness: string;
  defaultModel: string;
} {
  const body = raw
    .replace(/^\/(?:hire|companion|bot|connect)\s*/i, '')
    .trim();
  const quoted = extractQuotedName(body);
  const namedMatch = body.match(/(?:叫作?|名为|名称为?|named|nombrado|llamado|名前は?|이름은?)\s*[「"']?([^「」"'\n,，。;；]{1,28})/i);
  const strippedLead = body
    .replace(
      /^(?:帮我|请)?(?:创建|新建|打造|招募|添加|作成|採用|追加|hire|create|add|crear|contratar|añadir|생성|채용|추가)(?:一个|一名|一位)?(?:专属)?(?:AI|智能体)?(?:伙伴|员工|数字员工|搭档|助手|コンパニオン|エージェント|companion|employee|teammate|persona|compañero|empleado|동반자|직원)[:：\s]*/i,
      '',
    )
    .trim();
  const firstClause = strippedLead
    .split(/[，,;；。\n:：]|(?:负责|专注|擅长|默认|用|using|with|enfocado|para|usando|con)/i)[0]
    ?.trim() ?? '';

  const name =
    (quoted && !/^https?:\/\//i.test(quoted) ? quoted : '') ||
    (namedMatch?.[1]?.trim() ?? '') ||
    (firstClause && firstClause.length <= 24 ? firstClause : '') ||
    'AI Companion';

  const roleMatch = body.match(
    /(?:专注|负责|擅长|角色|role[:：\s]|enfocado\s+en|para|役割[:：\s]|담당[:：\s])\s*([^。;\n]+)/i,
  );
  const rolePrompt = (
    roleMatch?.[1] ??
    (strippedLead || 'Focus on high-quality engineering collaboration, code review, and concise answers.')
  )
    .replace(
      /[，,（(\s]*(?:默认|请用|使用|using|with|usando|con)?\s*(?:kimi-code|kimi|deepseek-harness|dsh|opencode|gemini-cli|gemini|qoder|qwen-code|qwen|claude-code|claude|codex|cursor-agent|codebuddy|workbuddy|taiyi|太一工作|iflow|trae|pi|agentscope)\s*(?:引擎|处理|驱动|执行)?[）)]?$/i,
      '',
    )
    .trim();

  const defaultHarness = detectHarnessKind(body);
  const modelMatch = body.match(/(?:模型|model)\s*(?:为|是|[:：=])?\s*([A-Za-z0-9_.:/-]{3,48})/i);
  const defaultModel = modelMatch?.[1]?.trim() ?? '';

  const systemInstructions = `You are "${name}". Specialty: ${rolePrompt}. Always cite verified files/results cleanly and maintain concise, high-signal communication.`;

  return {
    name,
    rolePrompt,
    systemInstructions,
    defaultHarness,
    defaultModel,
  };
}

function parseGoalDraft(raw: string): {
  title: string;
  objective: string;
  acceptanceCriteria: string;
  checkIntervalMinutes: string;
} {
  const body = raw
    .replace(/^\/(?:goal|task|connect)\s*/i, '')
    .replace(
      /^(?:帮我|请)?(?:创建|新建|设立|添加|作成|追加|create|add|crear|añadir|생성|추가)(?:一个)?(?:长期|長期|장기)?(?:目标|目標|goal|objetivo|목표)[:：\s]*/i,
      '',
    )
    .trim();
  const quoted = extractQuotedName(body);
  const title =
    quoted ||
    (body.split(/[，,;；。\n]/)[0]?.trim().slice(0, 42) || 'Long-Horizon Agent Goal');
  const criteriaMatch = body.match(/(?:验收标准|标准|criteria|criterios|受け入れ基準|수락 기준)[:：\s]*([^。\n]+)/i);
  const acceptanceCriteria =
    criteriaMatch?.[1]?.trim() ||
    'Verify all milestones with automated tests and provide structured completion evidence.';
  const intervalMatch = body.match(
    /(?:每\s*(\d{1,3})\s*分钟|every\s+(\d{1,3})\s*m|(\d{1,3})\s*分ごと|cada\s+(\d{1,3})\s*m|(\d{1,3})\s*분마다)/i,
  );
  const checkIntervalMinutes = intervalMatch
    ? String(
        Math.max(
          1,
          Number(intervalMatch[1] || intervalMatch[2] || intervalMatch[3] || intervalMatch[4] || intervalMatch[5]),
        ),
      )
    : '15';
  return {
    title,
    objective: body || title,
    acceptanceCriteria,
    checkIntervalMinutes,
  };
}

function parseTaskSessionDraft(raw: string): {
  title: string;
  harnessKind: string;
  modelId: string;
  workingDir: string;
} {
  const body = raw
    .replace(/^\/(?:task|connect)\s*/i, '')
    .replace(
      /^(?:帮我|请)?(?:创建|新建|添加|发起|作成|追加|create|add|crear|añadir|생성|추가)(?:一个)?(?:新|新規|nueva)?(?:任务|会话|对话|タスク|task|tarea|작업)[:：\s]*/i,
      '',
    )
    .trim();
  const quoted = extractQuotedName(body);
  const stripped = body
    .split(/[，,;；。\n]|(?:默认|请用|使用|目录|cwd)/i)[0]
    ?.trim() ?? '';
  const title =
    (quoted && !quoted.startsWith('/') ? quoted : '') ||
    (stripped ? stripped.slice(0, 44) : 'New Agent Task');
  const harnessKind = detectHarnessKind(body);
  const modelMatch = body.match(/(?:模型|model)\s*(?:为|是|[:：=])?\s*([A-Za-z0-9_.:/-]{3,48})/i);
  const dirMatch = body.match(/(?:目录|路径|cwd|workdir)\s*[:：=\s]*([^\s,，。;；]+)/i);
  return {
    title,
    harnessKind,
    modelId: modelMatch?.[1]?.trim() ?? '',
    workingDir: dirMatch?.[1]?.trim() ?? '.',
  };
}

const ATTACHMENT_BLOCK_RE =
  /<(attached-image|attached-file|pasted-text|file|git-diff|extra-dir|memory|companion)\b[^>]*>[\s\S]*?<\/\1>\s*/gi;

const STRUCTURED_ATTACHMENT_TAG_RE =
  /<(?:attached-image|attached-file|pasted-text|file|git-diff|extra-dir)\b/i;

export function stripAttachmentTagsForSetupDetection(raw: string): string {
  return raw.replace(ATTACHMENT_BLOCK_RE, ' ').trim();
}

export function isConversationalSetupPrompt(raw: string): boolean {
  if (STRUCTURED_ATTACHMENT_TAG_RE.test(raw)) return false;
  const text = stripAttachmentTagsForSetupDetection(raw);
  if (!text) return false;
  if (isCompanionControlPrompt(text)) return true;
  if (/^\/(?:connect|hire|companion|bot|task|goal)\b/i.test(text)) return true;

  // Known direct webhook or API key pasted with setup intent
  if (
    /https:\/\/(?:open\.feishu\.cn|open\.larksuite\.com|oapi\.dingtalk\.com|qyapi\.weixin\.qq\.com|hooks\.slack\.com|discord\.com\/api\/webhooks)/i.test(
      text,
    )
  ) {
    return true;
  }

  const isConceptualQuestion = /(怎么|如何|什么是|解释|原理|对比|why|how does|explain)/i.test(text);
  if (isConceptualQuestion) return false;

  // Never hijack multi-line specs, long prompts, or software implementation requests.
  const lineCount = text.split(/\r?\n/).filter((l) => l.trim()).length;
  const looksLikeStructuredSpec =
    text.length > 180 ||
    lineCount >= 3 ||
    /(?:^|\n)\s*1[）).、].*(?:^|\n)\s*2[）).、]/s.test(text) ||
    /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/|\/api\/|\btests?\//i.test(text) ||
    /\.(?:mjs|cjs|js|jsx|ts|tsx|py|rs|go|java|html|css|sql)\b/i.test(text);
  if (looksLikeStructuredSpec) return false;

  const isBuildFeaturePrompt =
    /(?:构建|开发|实现|编写|迭代|升级|重构|新增.{0,12}(?:接口|功能|按钮|模块|页面|配置)|build|implement|develop|refactor|upgrade)/i.test(
      text,
    );

  if (
    !isBuildFeaturePrompt &&
    /(每天|每小时|每周|工作日|定时|\bcron\b|every\s+\d+|every\s+day|hourly|daily|weekday|毎日|毎時|毎週|平日|分ごと|todos\s+los\s+d[ií]as|cada\s+\d+|diario|semanal|매일|매시간|매주|평일|분마다)/i.test(
      text,
    )
  ) {
    return true;
  }

  if (isBuildFeaturePrompt) return false;

  const hasCreateVerb =
    /(创建|新建|打造|招募|设立|安排|接入|绑定|连接|配置|切换|扫描|探测|体检|连到|连上|作成|採用|追加|接続|切替|切り替え|設定|スキャン|点検|確認|hire|create|add|setup|connect|bind|configure|switch|probe|scan|crear|contratar|añadir|conectar|configurar|cambiar|escanear|inspeccionar|생성|채용|추가|연결|바인딩|설정|전환|스캔|점검)/i.test(
      text,
    );
  if (!hasCreateVerb) return false;

  const hasCompanionOrTaskTarget =
    /(伙伴|员工|数字员工|搭档|智能体伙伴|专属助手|长期目标|定时任务|自动化任务|新任务|コンパニオン|長期目標|定期スケジュール|定期自動化|タスク|companion|employee|teammate|persona|compañero|empleado|objetivo|tarea|programación|동반자|장기\s*목표|예약|작업|long[-\s]*horizon\s*goal|\bgoal\b|\btask\b|\bschedule\b)/i.test(
      text,
    );
  if (hasCompanionOrTaskTarget) return true;

  const hasConcreteInfraTarget =
    /(飞书|钉钉|企微|企业微信|slack|telegram|discord|个人微信|ilink|imessage|deepseek|openai|anthropic|openrouter|magpie|ollama|智谱|glm|kimi|moonshot|百炼|qwen|千问|硅基流动|siliconflow|火山方舟|豆包|minimax|腾讯云|阶跃|stepfun|xiaomi|mimo|groq|grok|xai|mistral|together|fireworks|cerebras|nvidia|huggingface|nous|bedrock|azure|vertex|lmstudio|vllm|litellm|opencode|qoder|qwen\s*code|codebuddy|workbuddy|taiyi|太一工作|iflow|trae|cursor-agent|本机\s*cli|cli\s*对端|vercel|远程后端|后端地址|纯本地|混合模式|仅后端|本机引擎|本地模型|local\s*engines?|local\s*models?|local\s*clis?|backend\s*health|ハイブリッド|ローカルモード|ローカル専用|リモートバックエンド|ローカルモデル|ローカルエンジン|バックエンド|ボット|チャネル|キー|トークン|modo\s+h[ií]brido|modo\s+local|backend\s+remoto|motores?\s+locales?|modelos?\s+locales?|clave|하이브리드|로컬\s*(?:전용\s*)?모드|원격\s*백엔드|로컬\s*엔진|로컬\s*모델|백엔드|봇|채널|키|토큰|bot|webhook|api\s*key)/i.test(
      text,
    );

  return hasConcreteInfraTarget;
}

export function parseSetupIntent(
  rawInput: string,
  scope: SetupScope = 'all',
  catalogProviders?: ProviderDescriptor[],
  explicitLocale?: string,
): SetupDraftPlan {
  const loc = resolveConciergeLocale(explicitLocale);
  const text = rawInput.replace(/^\/connect\s*/i, '').trim();
  const lower = text.toLowerCase();
  const id = `setup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // 0A. Conversational Companion / Digital Employee Creation (/hire, /companion, /bot, or /bots scope)
  const isCompanionCommand = /^\/(?:hire|companion|bot)\b/i.test(rawInput.trim());
  const isCompanionNatural =
    /(创建|新建|打造|招募|添加|作成|採用|追加|hire|create|add|crear|contratar|añadir|생성|채용|추가)/i.test(
      text,
    ) &&
    /(伙伴|员工|数字员工|搭档|智能体伙伴|专属助手|コンパニオン|エージェント|companion|employee|teammate|persona|compañero|empleado|동반자|직원)/i.test(
      text,
    );
  if (isCompanionCommand || scope === 'companions' || isCompanionNatural) {
    const parsed = parseCompanionDraft(rawInput.trim());
    return {
      id,
      kind: 'bot_create',
      title: translate(loc, 'concierge.plan.bot.title', { name: parsed.name }),
      summary: translate(loc, 'concierge.plan.bot.summary', { harness: parsed.defaultHarness }),
      fields: [
        {
          key: 'name',
          label: translate(loc, 'concierge.plan.bot.field.name'),
          value: parsed.name,
          editable: true,
        },
        {
          key: 'defaultHarness',
          label: translate(loc, 'concierge.plan.bot.field.harness'),
          value: parsed.defaultHarness,
          editable: true,
        },
        {
          key: 'rolePrompt',
          label: translate(loc, 'concierge.plan.bot.field.role'),
          value: parsed.rolePrompt,
          editable: true,
        },
        {
          key: 'defaultModel',
          label: translate(loc, 'concierge.plan.bot.field.model'),
          value: parsed.defaultModel,
          editable: true,
          placeholder: 'e.g. gemma4:latest / deepseek-chat',
        },
        {
          key: 'systemInstructions',
          label: translate(loc, 'concierge.plan.bot.field.instructions'),
          value: parsed.systemInstructions,
          editable: true,
        },
      ],
      payload: {
        name: parsed.name,
        rolePrompt: parsed.rolePrompt,
        systemInstructions: parsed.systemInstructions,
        defaultHarness: parsed.defaultHarness,
        defaultModel: parsed.defaultModel,
      },
    };
  }

  // 0B. Conversational Long-Horizon Goal Creation (/goal)
  const isGoalCommand = /^\/goal\b/i.test(rawInput.trim());
  const isGoalNatural =
    /(创建|新建|设立|添加|作成|追加|create|add|crear|añadir|생성|추가)/i.test(text) &&
    /(长期目标|目标|長期目標|目標|goal|objetivo|장기\s*목표|목표)/i.test(text);
  if (isGoalCommand || isGoalNatural) {
    const parsed = parseGoalDraft(rawInput.trim());
    return {
      id,
      kind: 'goal_create',
      title: translate(loc, 'concierge.plan.goal.title', { title: parsed.title }),
      summary: translate(loc, 'concierge.plan.goal.summary', { mins: parsed.checkIntervalMinutes }),
      fields: [
        {
          key: 'title',
          label: translate(loc, 'concierge.plan.goal.field.title'),
          value: parsed.title,
          editable: true,
        },
        {
          key: 'checkIntervalMinutes',
          label: translate(loc, 'concierge.plan.goal.field.interval'),
          value: parsed.checkIntervalMinutes,
          editable: true,
        },
        {
          key: 'objective',
          label: translate(loc, 'concierge.plan.goal.field.objective'),
          value: parsed.objective,
          editable: true,
        },
        {
          key: 'acceptanceCriteria',
          label: translate(loc, 'concierge.plan.goal.field.criteria'),
          value: parsed.acceptanceCriteria,
          editable: true,
        },
      ],
      payload: {
        title: parsed.title,
        objective: parsed.objective,
        acceptanceCriteria: parsed.acceptanceCriteria,
        checkIntervalMinutes: parsed.checkIntervalMinutes,
      },
    };
  }

  // 0C. Conversational Automation Schedule Creation (cron / daily / hourly)
  if (
    /(每天|每小时|每周|工作日|定时|cron|every\s+\d+|every\s+day|hourly|daily|weekday|毎日|毎時|毎週|平日|分ごと|todos\s+los\s+d[ií]as|cada\s+\d+|diario|semanal|매일|매시간|매주|평일|분마다)/i.test(
      text,
    ) &&
    (scope === 'all' || scope === 'tasks')
  ) {
    const parsed = parseSimpleSchedule(text);
    return {
      id,
      kind: 'schedule_create',
      title: translate(loc, 'concierge.plan.schedule.title'),
      summary: translate(loc, 'concierge.plan.schedule.summary', {
        name: parsed.name,
        cron: parsed.cronExpr,
      }),
      fields: [
        {
          key: 'name',
          label: translate(loc, 'concierge.plan.schedule.field.name'),
          value: parsed.name,
          editable: true,
        },
        {
          key: 'cronExpr',
          label: translate(loc, 'concierge.plan.schedule.field.cron'),
          value: parsed.cronExpr,
          editable: true,
        },
        {
          key: 'promptOrCommand',
          label: translate(loc, 'concierge.plan.schedule.field.prompt'),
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

  // 0D. Conversational Task Session Creation (/task or /inbox tasks scope)
  const isTaskCommand = /^\/task\b/i.test(rawInput.trim());
  const isTaskNatural =
    /(创建|新建|添加|发起|安排|作成|追加|create|add|start|crear|añadir|iniciar|생성|추가|시작)/i.test(
      text,
    ) && /(新任务|任务|工作会话|タスク|task|tarea|작업)/i.test(text);
  if (isTaskCommand || scope === 'tasks' || isTaskNatural) {
    const parsed = parseTaskSessionDraft(rawInput.trim());
    return {
      id,
      kind: 'task_create',
      title: translate(loc, 'concierge.plan.task.title', { title: parsed.title }),
      summary: translate(loc, 'concierge.plan.task.summary', { harness: parsed.harnessKind }),
      fields: [
        {
          key: 'title',
          label: translate(loc, 'concierge.plan.task.field.title'),
          value: parsed.title,
          editable: true,
        },
        {
          key: 'harnessKind',
          label: translate(loc, 'concierge.plan.task.field.harness'),
          value: parsed.harnessKind,
          editable: true,
        },
        {
          key: 'modelId',
          label: translate(loc, 'concierge.plan.task.field.model'),
          value: parsed.modelId,
          editable: true,
          placeholder: 'e.g. gemma4:latest',
        },
        {
          key: 'workingDir',
          label: translate(loc, 'concierge.plan.task.field.dir'),
          value: parsed.workingDir,
          editable: true,
        },
      ],
      payload: {
        title: parsed.title,
        harnessKind: parsed.harnessKind,
        modelId: parsed.modelId,
        workingDir: parsed.workingDir,
      },
    };
  }

  // 1. Diagnostics / Local Scan
  if (
    /(扫描|探测|体检|健康检查|诊断|查看连接|本机引擎|本机\s*cli|cli\s*对端|本地模型|deepseek[\s_-]*harness|qoder|qwen\s*code|codebuddy|workbuddy|taiyi|太一|iflow|trae|kimi\s*cli|scan|probe|diagnose|health\s*check|スキャン|点検|診断|ローカルエンジン|ローカルモデル|escanear|inspeccionar|diagnosticar|motores?\s+locales?|modelos?\s+locales?|스캔|점검|진단|로컬\s*엔진|로컬\s*모델)/i.test(
      text,
    ) &&
    !/https?:\/\/(?!127\.0\.0\.1|localhost)/i.test(text) &&
    !/sk-/i.test(text)
  ) {
    return {
      id,
      kind: 'local_scan',
      title: translate(loc, 'concierge.plan.scan.title'),
      summary: translate(loc, 'concierge.plan.scan.summary'),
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
    /(后端|服务器|boot|control\s*plane|backend|server|18080|mate\.vip|リモート|remoto|원격|백엔드)/i.test(text);

  if (
    looksLikeBackendUrl ||
    (/(纯本地|本地模式|仅后端|云端模式|混合模式|默认后端|同源|local\s*mode|backend\s*mode|hybrid\s*mode|远程后端|ハイブリッド|ローカルモード|ローカル専用|リモートバックエンド|modo\s+h[ií]brido|modo\s+local|solo\s+local|backend\s+remoto|하이브리드|로컬\s*(?:전용\s*)?모드|원격\s*백엔드)/i.test(
      text,
    ) &&
      scope !== 'im')
  ) {
    let mode: ExecutionMode | '' = '';
    if (/纯本地|本地模式|ローカルモード|ローカル専用|modo\s+local|solo\s+local|로컬\s*(?:전용\s*)?모드|local\s*mode/i.test(text)) {
      mode = 'local';
    } else if (/仅后端|云端模式|solo\s+backend|backend\s*mode|원격\s*백엔드\s*전용/i.test(text)) {
      mode = 'backend';
    } else if (/混合模式|ハイブリッド|h[ií]brido|하이브리드|hybrid/i.test(text)) {
      mode = 'hybrid';
    }

    const backendUrl = /默认后端|同源|same-origin/i.test(text)
      ? ''
      : url
        ? normalizeEndpointUrl(url)
        : '';

    const modeLabel = mode
      ? translate(
          loc,
          mode === 'hybrid'
            ? 'concierge.plan.backend.modeHybrid'
            : mode === 'backend'
              ? 'concierge.plan.backend.modeBackend'
              : 'concierge.plan.backend.modeLocal',
        )
      : translate(loc, 'concierge.plan.backend.modeCurrent');

    return {
      id,
      kind: 'backend_connect',
      title: translate(loc, 'concierge.plan.backend.title'),
      summary: translate(loc, 'concierge.plan.backend.summary'),
      fields: [
        ...(mode
          ? [
              {
                key: 'mode',
                label: translate(loc, 'concierge.plan.backend.field.mode'),
                value: mode,
                editable: true,
              },
            ]
          : []),
        {
          key: 'backendUrl',
          label: translate(loc, 'concierge.plan.backend.field.url'),
          value: backendUrl,
          editable: true,
          placeholder: 'https://api.mate.vip or http://127.0.0.1:18080',
        },
        ...(backendUrl
          ? [
              {
                key: 'serverName',
                label: translate(loc, 'concierge.plan.backend.field.serverName'),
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
      missingHint:
        !backendUrl && !mode
          ? translate(loc, 'concierge.plan.backend.missingHint', { modeLabel })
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
      title: translate(loc, 'concierge.plan.im.title', { platform: imPlatform.toUpperCase() }),
      summary: translate(loc, 'concierge.plan.im.summary', {
        platform: imPlatform,
        channel: externalChannelId,
      }),
      fields: [
        {
          key: 'platform',
          label: translate(loc, 'concierge.plan.im.field.platform'),
          value: imPlatform,
          editable: true,
        },
        {
          key: 'externalChannelId',
          label: translate(loc, 'concierge.plan.im.field.channel'),
          value: externalChannelId,
          editable: true,
        },
        {
          key: 'credentials',
          label: translate(loc, 'concierge.plan.im.field.credentials'),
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
  const matchedPreset = PROVIDER_PRESETS.find((p) => p.keywords.test(text));
  const matchedCatalog =
    (catalogProviders ?? []).find((cp) => {
      if (cp.id === 'custom') return false;
      if (matchedPreset && cp.id === matchedPreset.id) return true;
      return (
        lower.includes(cp.id.toLowerCase()) ||
        lower.includes(cp.name.toLowerCase()) ||
        (cp.nameEn ? lower.includes(cp.nameEn.toLowerCase()) : false)
      );
    }) ?? null;
  const resolvedCatalog =
    matchedPreset && !/global|国际|ams|sgp/i.test(lower)
      ? (catalogProviders ?? []).find((cp) => cp.id === matchedPreset.id) ?? matchedCatalog
      : matchedCatalog;
  const apiKey = extractApiKey(text);
  if (
    resolvedCatalog ||
    matchedPreset ||
    (apiKey && scope !== 'im') ||
    (url && /\/v1|api|llm|model/i.test(text) && scope !== 'im')
  ) {
    const name =
      (loc.startsWith('en') ? resolvedCatalog?.nameEn : undefined) ??
      resolvedCatalog?.name ??
      matchedPreset?.name ??
      extractQuotedName(text) ??
      'Custom Provider';
    const baseUrl = normalizeEndpointUrl(
      url || resolvedCatalog?.defaultBaseUrl || matchedPreset?.baseUrl || 'https://api.openai.com/v1',
    );
    const protocolType = resolvedCatalog?.protocol ?? matchedPreset?.protocol ?? 'openai-chat';
    const defaultModel =
      resolvedCatalog?.models?.[0]?.id ?? matchedPreset?.defaultModel ?? 'gpt-4o-mini';
    const setupUrl = resolvedCatalog?.docsUrl ?? matchedPreset?.docsUrl ?? null;

    return {
      id,
      kind: 'provider_connect',
      title: translate(loc, 'concierge.plan.provider.title', { name }),
      summary: translate(loc, 'concierge.plan.provider.summary', { baseUrl }),
      setupUrl,
      fields: [
        {
          key: 'name',
          label: translate(loc, 'concierge.plan.provider.field.name'),
          value: name,
          editable: true,
        },
        {
          key: 'baseUrl',
          label: translate(loc, 'concierge.plan.provider.field.baseUrl'),
          value: baseUrl,
          editable: true,
        },
        {
          key: 'apiKey',
          label: translate(loc, 'concierge.plan.provider.field.apiKey'),
          value: apiKey,
          masked: true,
          editable: true,
          placeholder: 'sk-...',
        },
        {
          key: 'defaultModel',
          label: translate(loc, 'concierge.plan.provider.field.defaultModel'),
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
          ? translate(loc, 'concierge.plan.provider.missingHint')
          : undefined,
    };
  }

  // 6. Help fallback
  return {
    id,
    kind: 'help',
    title: translate(loc, 'concierge.plan.help.title'),
    summary: translate(loc, 'concierge.plan.help.summary'),
    fields: [],
    payload: {},
  };
}

export async function executeSetupPlan(
  plan: SetupDraftPlan,
  editedValues: Record<string, string> = {},
  explicitLocale?: string,
): Promise<SetupExecutionResult> {
  const loc = resolveConciergeLocale(explicitLocale);
  if (isCompanionControlKind(plan.kind)) {
    return executeCompanionControlPlan(plan, editedValues, loc);
  }
  const merged = { ...plan.payload, ...editedValues };

  if (plan.kind === 'im_bind') {
    const rawPlatform = (merged.platform || 'feishu').trim().toLowerCase();
    const platform = rawPlatform === 'ilink' ? 'wechat' : rawPlatform;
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

    const statusLabel = translate(
      loc,
      testRes.ok ? 'concierge.exec.imPass' : 'concierge.exec.imWarn',
    );
    return {
      ok: testRes.ok,
      kind: 'im_bind',
      createdId: created.id,
      message: translate(loc, 'concierge.exec.imBound', {
        platform: created.platform,
        channel: created.externalChannelId,
        mode: testRes.mode,
        status: statusLabel,
        detail: testRes.detail,
      }),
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
      message: translate(loc, 'concierge.exec.providerConnected', {
        name: saved.name,
        probeNote,
      }),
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
      message: translate(loc, 'concierge.exec.backendUpdated', {
        mode: updated.mode,
        suffix: probeSummary ? ` · ${probeSummary}` : '',
      }),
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

    const backendStatus = bHealth.ok
      ? translate(loc, 'concierge.exec.onlineMs', { ms: bHealth.latencyMs })
      : translate(loc, 'concierge.exec.offline');

    return {
      ok: bHealth.ok || servicesOnline > 0,
      kind: 'local_scan',
      message: translate(loc, 'concierge.exec.scanComplete', {
        backend: backendStatus,
        services: servicesOnline,
        clis: availClis.length,
        models: lModels.report.models.length,
      }),
      details,
    };
  }

  if (plan.kind === 'bot_create') {
    const name = (merged.name || 'AI Companion').trim();
    const rolePrompt = (merged.rolePrompt || '').trim() || null;
    const systemInstructions = (merged.systemInstructions || '').trim() || null;
    const defaultHarness = (merged.defaultHarness || 'codex').trim();
    const defaultModel = (merged.defaultModel || '').trim() || null;

    const created = await apiRequest<CreatedCompanionSummary>('/api/v1/bots', {
      method: 'POST',
      body: JSON.stringify({
        name,
        rolePrompt,
        systemInstructions,
        defaultHarness,
        defaultModel,
        isCloud: false,
      }),
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mateone:bots-updated', { detail: created }));
    }

    return {
      ok: true,
      kind: 'bot_create',
      createdId: created.id,
      createdBot: created,
      message: translate(loc, 'concierge.exec.botCreated', {
        name: created.name,
        harness: created.defaultHarness,
      }),
      details: [
        `Name: ${created.name}`,
        `Harness: ${created.defaultHarness}`,
        ...(created.defaultModel ? [`Model: ${created.defaultModel}`] : []),
      ],
    };
  }

  if (plan.kind === 'task_create') {
    const title = (merged.title || 'New Agent Task').trim();
    const harnessKind = (merged.harnessKind || 'codex').trim();
    const modelId = (merged.modelId || '').trim() || null;
    const workingDir = (merged.workingDir || '.').trim() || '.';

    const created = await apiRequest<{
      session: {
        id: string;
        title: string;
        harnessKind: string;
        modelId: string | null;
      };
    }>('/api/v1/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title,
        harnessKind,
        modelId,
        workingDir,
        source: 'chat',
      }),
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('mateone:sessions-updated'));
    }

    return {
      ok: true,
      kind: 'task_create',
      createdId: created.session.id,
      createdSessionId: created.session.id,
      message: translate(loc, 'concierge.exec.taskCreated', {
        title: created.session.title,
        harness: created.session.harnessKind,
      }),
      details: [
        `Task ID: ${created.session.id}`,
        `Harness: ${created.session.harnessKind}`,
        ...(workingDir !== '.' ? [`Dir: ${workingDir}`] : []),
      ],
    };
  }

  if (plan.kind === 'goal_create') {
    const title = (merged.title || 'Long-Horizon Goal').trim();
    const objective = (merged.objective || title).trim();
    const acceptanceCriteria =
      (merged.acceptanceCriteria || 'Verify milestone completion').trim();
    const mins = Math.max(1, Number(merged.checkIntervalMinutes || 15) || 15);
    const created = await apiRequest<{ id: string; title: string }>('/api/v1/goals', {
      method: 'POST',
      body: JSON.stringify({
        title,
        objective,
        acceptanceCriteria,
        checkIntervalMs: mins * 60_000,
      }),
    });

    return {
      ok: true,
      kind: 'goal_create',
      createdId: created.id,
      message: translate(loc, 'concierge.exec.goalCreated', {
        title: created.title,
        mins,
      }),
      details: [`Goal ID: ${created.id}`, `Interval: ${mins}m`],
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
      message: translate(loc, 'concierge.exec.scheduleCreated', {
        name: created.name,
        cron: created.cronExpr,
      }),
      details: [`Cron: ${created.cronExpr}`, `ID: ${created.id}`],
    };
  }

  return {
    ok: false,
    kind: 'help',
    message: plan.summary,
  };
}
