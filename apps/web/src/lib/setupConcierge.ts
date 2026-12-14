import { apiRequest, probeBackendHealth } from './api';
import type { ProviderDescriptor } from '../features/models/types';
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

export type SetupScope = 'all' | 'im' | 'connection' | 'models' | 'companions' | 'tasks';

export type SetupActionKind =
  | 'im_bind'
  | 'provider_connect'
  | 'backend_connect'
  | 'local_scan'
  | 'schedule_create'
  | 'bot_create'
  | 'goal_create'
  | 'task_create'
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
  setupUrl?: string | null;
  fields: SetupParsedField[];
  payload: Record<string, string>;
  missingHint?: string;
  missingHintZh?: string;
  autoExecutable?: boolean;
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
  messageZh: string;
  details?: string[];
  createdId?: string;
  createdBot?: CreatedCompanionSummary;
  createdSessionId?: string;
}

interface ProviderPresetSpec {
  id: string;
  name: string;
  baseUrl: string;
  protocol: string;
  defaultModel: string;
  docsUrl: string;
  keywords: RegExp;
}

const PROVIDER_PRESETS: ProviderPresetSpec[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    protocol: 'openai-chat',
    defaultModel: 'deepseek-chat',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    keywords: /deepseek|深度求索/i,
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    protocol: 'anthropic',
    defaultModel: 'claude-sonnet-5-5',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    keywords: /anthropic|claude|\bsk-ant-/i,
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    protocol: 'openai-chat',
    defaultModel: 'grok-4',
    docsUrl: 'https://console.x.ai/team/default/api-keys',
    keywords: /\bxai\b|grok|\bxai-/i,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'openai-chat',
    defaultModel: 'openai/gpt-4o-mini',
    docsUrl: 'https://openrouter.ai/settings/keys',
    keywords: /openrouter|\bsk-or-/i,
  },
  {
    id: 'google-gemini-api',
    name: 'Google Gemini API',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    protocol: 'openai-chat',
    defaultModel: 'gemini-2.5-flash',
    docsUrl: 'https://aistudio.google.com/apikey',
    keywords: /gemini|google\s*ai|\bAIza[A-Za-z0-9_-]{12,}/i,
  },
  {
    id: 'zhipu-glm-cn',
    name: '智谱 GLM（中国大陆）',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    protocol: 'openai-chat',
    defaultModel: 'glm-4.5',
    docsUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    keywords: /智谱|bigmodel|zhipu|\bglm\b|z\.ai/i,
  },
  {
    id: 'moonshot-kimi-cn',
    name: 'Kimi (Moonshot 中国大陆)',
    baseUrl: 'https://api.moonshot.cn/v1',
    protocol: 'openai-chat',
    defaultModel: 'kimi-k2.5',
    docsUrl: 'https://platform.moonshot.cn/console/api-keys',
    keywords: /moonshot|kimi|月之暗面/i,
  },
  {
    id: 'aliyun-bailian-coding',
    name: '阿里云百炼 Coding Plan（包月）',
    baseUrl: 'https://coding.dashscope.aliyuncs.com/apps/anthropic',
    protocol: 'anthropic',
    defaultModel: 'qwen3-coder-plus',
    docsUrl: 'https://bailian.console.aliyun.com/cn-beijing/?tab=plan#/efm/subscription/coding-plan',
    keywords: /百炼|bailian|dashscope|通义|qwen|千问|阿里云/i,
  },
  {
    id: 'minimax-cn',
    name: 'MiniMax（中国大陆）',
    baseUrl: 'https://api.minimaxi.com/anthropic',
    protocol: 'anthropic',
    defaultModel: 'MiniMax-M2.5',
    docsUrl: 'https://platform.minimaxi.com/user-center/basic-information/interface-key',
    keywords: /minimax/i,
  },
  {
    id: 'volcengine-api',
    name: '火山方舟 API',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    protocol: 'openai-chat',
    defaultModel: 'doubao-seed-2.0-code',
    docsUrl: 'https://console.volcengine.com/ark/',
    keywords: /火山|volcengine|volces|豆包|doubao/i,
  },
  {
    id: 'siliconflow-cn',
    name: '硅基流动（中国大陆）',
    baseUrl: 'https://api.siliconflow.cn/v1',
    protocol: 'openai-chat',
    defaultModel: 'Pro/deepseek-ai/DeepSeek-V3',
    docsUrl: 'https://cloud.siliconflow.cn/account/ak',
    keywords: /硅基流动|siliconflow/i,
  },
  {
    id: 'tencentcloud-coding-plan',
    name: '腾讯云 Coding Plan',
    baseUrl: 'https://api.lkeap.cloud.tencent.com/coding/v3',
    protocol: 'openai-chat',
    defaultModel: 'hunyuan-t1',
    docsUrl: 'https://console.cloud.tencent.com/',
    keywords: /腾讯云|tencent|lkeap|混元/i,
  },
  {
    id: 'xiaomi-mimo-api-cn',
    name: '小米 MiMo API（按量）',
    baseUrl: 'https://api.xiaomimimo.com/v1',
    protocol: 'openai-chat',
    defaultModel: 'mimo-v2.5',
    docsUrl: 'https://platform.xiaomimimo.com/',
    keywords: /小米|xiaomi|mimo/i,
  },
  {
    id: 'stepfun',
    name: '阶跃星辰',
    baseUrl: 'https://api.stepfun.com/v1',
    protocol: 'openai-chat',
    defaultModel: 'step-3.5-flash',
    docsUrl: 'https://platform.stepfun.com/interface-key',
    keywords: /阶跃|stepfun/i,
  },
  {
    id: 'longcat',
    name: 'LongCat',
    baseUrl: 'https://api.longcat.chat/openai',
    protocol: 'openai-chat',
    defaultModel: 'LongCat-Flash-Chat',
    docsUrl: 'https://longcat.chat/platform/api_keys',
    keywords: /longcat|美团/i,
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    protocol: 'openai-chat',
    defaultModel: 'llama-3.3-70b-versatile',
    docsUrl: 'https://console.groq.com/keys',
    keywords: /groq|\bgsk_/i,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    protocol: 'openai-chat',
    defaultModel: 'mistral-large-latest',
    docsUrl: 'https://console.mistral.ai/api-keys',
    keywords: /mistral|codestral/i,
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    protocol: 'openai-chat',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    docsUrl: 'https://api.together.ai/settings/projects/~current/api-keys',
    keywords: /together/i,
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    protocol: 'openai-chat',
    defaultModel: 'accounts/fireworks/models/deepseek-v3',
    docsUrl: 'https://app.fireworks.ai/settings/users/api-keys',
    keywords: /fireworks/i,
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    protocol: 'openai-chat',
    defaultModel: 'llama-3.3-70b',
    docsUrl: 'https://cloud.cerebras.ai/',
    keywords: /cerebras/i,
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    protocol: 'openai-chat',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    docsUrl: 'https://build.nvidia.com/',
    keywords: /nvidia|nim/i,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    baseUrl: 'https://router.huggingface.co/v1',
    protocol: 'openai-chat',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    docsUrl: 'https://huggingface.co/settings/tokens',
    keywords: /huggingface|hugging\s*face|\bhf_/i,
  },
  {
    id: 'nous',
    name: 'Nous Research (Hermes)',
    baseUrl: 'https://inference-api.nousresearch.com/v1',
    protocol: 'openai-chat',
    defaultModel: 'Hermes-4-70B',
    docsUrl: 'https://portal.nousresearch.com/',
    keywords: /nous|hermes/i,
  },
  {
    id: 'vercel-ai-gateway',
    name: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    protocol: 'openai-chat',
    defaultModel: 'anthropic/claude-sonnet-4',
    docsUrl: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys',
    keywords: /vercel/i,
  },
  {
    id: 'opencode',
    name: 'OpenCode Zen',
    baseUrl: 'https://opencode.ai/zen/v1',
    protocol: 'openai-chat',
    defaultModel: 'claude-sonnet-4-5',
    docsUrl: 'https://opencode.ai/auth',
    keywords: /opencode/i,
  },
  {
    id: 'magpie',
    name: 'Magpie',
    baseUrl: 'http://127.0.0.1:3425/v1',
    protocol: 'openai-chat',
    defaultModel: 'auto',
    docsUrl: 'https://usemagpie.ai/docs/integrate',
    keywords: /magpie|:3425/i,
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    protocol: 'openai-chat',
    defaultModel: 'deepseek-r1:7b',
    docsUrl: 'https://ollama.com/library',
    keywords: /ollama|:11434/i,
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    protocol: 'openai-chat',
    defaultModel: 'local-model',
    docsUrl: 'https://lmstudio.ai/docs/app/api',
    keywords: /lmstudio|lm\s*studio|:1234/i,
  },
  {
    id: 'vllm',
    name: 'vLLM',
    baseUrl: 'http://127.0.0.1:8000/v1',
    protocol: 'openai-chat',
    defaultModel: 'local-model',
    docsUrl: 'https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html',
    keywords: /\bvllm\b|:8000/i,
  },
  {
    id: 'litellm',
    name: 'LiteLLM Proxy',
    baseUrl: 'http://127.0.0.1:4000/v1',
    protocol: 'openai-chat',
    defaultModel: 'gpt-4o',
    docsUrl: 'https://docs.litellm.ai/docs/proxy/quick_start',
    keywords: /litellm|:4000/i,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'openai-responses',
    defaultModel: 'gpt-4o',
    docsUrl: 'https://platform.openai.com/api-keys',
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
  const prefixed = text.match(/\b(?:sk|gsk|xai|hf)_[A-Za-z0-9_-]{10,}\b|\b(?:sk|xai)-[A-Za-z0-9_-]{12,}\b|\bAIza[A-Za-z0-9_-]{16,}\b/);
  if (prefixed) return prefixed[0];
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
  const namedMatch = body.match(/(?:叫作?|名为|名称为?|named)\s*[「"']?([^「」"'\n,，。;；]{1,28})/i);
  const strippedLead = body
    .replace(/^(?:帮我|请)?(?:创建|新建|打造|招募|添加|hire|create|add)(?:一个|一名|一位)?(?:专属)?(?:AI|智能体)?(?:伙伴|员工|数字员工|搭档|助手|companion|employee|teammate|persona)[:：\s]*/i, '')
    .trim();
  const firstClause = strippedLead
    .split(/[，,;；。\n]|(?:负责|专注|擅长|默认|用|using|with)/i)[0]
    ?.trim() ?? '';

  const name =
    (quoted && !/^https?:\/\//i.test(quoted) ? quoted : '') ||
    (namedMatch?.[1]?.trim() ?? '') ||
    (firstClause && firstClause.length <= 24 ? firstClause : '') ||
    'AI 伙伴';

  const roleMatch = body.match(/(?:专注|负责|擅长|角色|role[:：\s])\s*([^。;\n]+)/i);
  const rolePrompt = (
    roleMatch?.[1] ??
    (strippedLead || 'Focus on high-quality engineering collaboration, code review, and concise answers.')
  )
    .replace(/[，,]?\s*(?:默认|请用|使用)?\s*(?:kimi-code|kimi|deepseek-harness|dsh|opencode|gemini-cli|gemini|qoder|qwen-code|qwen|claude-code|claude|codex|cursor-agent|codebuddy|workbuddy|taiyi|太一工作|iflow|trae|pi|agentscope)\s*(?:引擎|处理|驱动|执行)?$/i, '')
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
    .replace(/^(?:帮我|请)?(?:创建|新建|设立|添加)(?:一个)?(?:长期)?(?:目标|goal)[:：\s]*/i, '')
    .trim();
  const quoted = extractQuotedName(body);
  const title =
    quoted ||
    (body.split(/[，,;；。\n]/)[0]?.trim().slice(0, 42) || 'Long-Horizon Agent Goal');
  const criteriaMatch = body.match(/(?:验收标准|标准|criteria)[:：\s]*([^。\n]+)/i);
  const acceptanceCriteria =
    criteriaMatch?.[1]?.trim() ||
    'Verify all milestones with automated tests and provide structured completion evidence.';
  const intervalMatch = body.match(/(?:每\s*(\d{1,3})\s*分钟|every\s+(\d{1,3})\s*m)/i);
  const checkIntervalMinutes = intervalMatch ? String(Math.max(1, Number(intervalMatch[1] || intervalMatch[2]))) : '15';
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
    .replace(/^(?:帮我|请)?(?:创建|新建|添加|发起)(?:一个)?(?:新)?(?:任务|会话|对话|task)[:：\s]*/i, '')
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

export function isConversationalSetupPrompt(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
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

  const hasCreateVerb =
    /(创建|新建|打造|招募|设立|安排|接入|绑定|连接|配置|切换|扫描|探测|体检|连到|连上|hire|create|add|setup|connect|bind|configure|switch|probe|scan)/i.test(
      text,
    );
  if (!hasCreateVerb) return false;

  const hasCompanionOrTaskTarget =
    /(伙伴|员工|数字员工|搭档|智能体伙伴|专属助手|长期目标|定时任务|自动化任务|新任务|companion|employee|teammate|persona|long[-\s]*horizon\s*goal|\bgoal\b|\btask\b|\bschedule\b)/i.test(
      text,
    );
  if (hasCompanionOrTaskTarget) return true;

  const hasConcreteInfraTarget =
    /(飞书|钉钉|企微|企业微信|slack|telegram|discord|个人微信|ilink|imessage|deepseek|openai|anthropic|openrouter|magpie|ollama|智谱|glm|kimi|moonshot|百炼|qwen|千问|硅基流动|siliconflow|火山方舟|豆包|minimax|腾讯云|阶跃|stepfun|xiaomi|mimo|groq|grok|xai|mistral|together|fireworks|cerebras|nvidia|huggingface|nous|bedrock|azure|vertex|lmstudio|vllm|litellm|opencode|qoder|qwen\s*code|codebuddy|workbuddy|taiyi|太一工作|iflow|trae|cursor-agent|本机\s*cli|cli\s*对端|vercel|远程后端|后端地址|纯本地|混合模式|仅后端|本机引擎|本地模型|bot|webhook|api\s*key)/i.test(
      text,
    );

  return hasConcreteInfraTarget;
}

export function parseSetupIntent(
  rawInput: string,
  scope: SetupScope = 'all',
  catalogProviders?: ProviderDescriptor[],
): SetupDraftPlan {
  const text = rawInput.replace(/^\/connect\s*/i, '').trim();
  const lower = text.toLowerCase();
  const id = `setup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // 0A. Conversational Companion / Digital Employee Creation (/hire, /companion, /bot, or /bots scope)
  const isCompanionCommand = /^\/(?:hire|companion|bot)\b/i.test(rawInput.trim());
  const isCompanionNatural =
    /(创建|新建|打造|招募|添加|hire|create|add)/i.test(text) &&
    /(伙伴|员工|数字员工|搭档|智能体伙伴|专属助手|companion|employee|teammate|persona)/i.test(text);
  if (isCompanionCommand || scope === 'companions' || isCompanionNatural) {
    const parsed = parseCompanionDraft(rawInput.trim());
    return {
      id,
      kind: 'bot_create',
      title: `Create Companion · ${parsed.name}`,
      titleZh: `创建数字员工 / 伙伴 · ${parsed.name}`,
      summary: `Create reusable AI companion using "${parsed.defaultHarness}" and add it to the sidebar.`,
      summaryZh: `将创建可复用伙伴档案，默认绑定「${parsed.defaultHarness}」引擎并即时显示在左侧伙伴栏。`,
      fields: [
        {
          key: 'name',
          label: 'Companion Name',
          labelZh: '伙伴 / 员工名称',
          value: parsed.name,
          editable: true,
        },
        {
          key: 'defaultHarness',
          label: 'Default Harness / CLI',
          labelZh: '默认引擎 (codex / opencode / kimi-code...)',
          value: parsed.defaultHarness,
          editable: true,
        },
        {
          key: 'rolePrompt',
          label: 'Role & Responsibilities',
          labelZh: '职责定位与人设',
          value: parsed.rolePrompt,
          editable: true,
        },
        {
          key: 'defaultModel',
          label: 'Default Model (Optional)',
          labelZh: '默认模型 (可选)',
          value: parsed.defaultModel,
          editable: true,
          placeholder: 'e.g. gemma4:latest / deepseek-chat',
        },
        {
          key: 'systemInstructions',
          label: 'System Instructions',
          labelZh: '系统提示词',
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
    /(创建|新建|设立|添加|create|add)/i.test(text) &&
    /(长期目标|目标|goal)/i.test(text);
  if (isGoalCommand || isGoalNatural) {
    const parsed = parseGoalDraft(rawInput.trim());
    return {
      id,
      kind: 'goal_create',
      title: `Create Long-Horizon Goal · ${parsed.title}`,
      titleZh: `创建长期追踪目标 · ${parsed.title}`,
      summary: `Register autonomous multi-checkpoint goal checked every ${parsed.checkIntervalMinutes}m.`,
      summaryZh: `将在「长期目标」看板登记周期性目标，每 ${parsed.checkIntervalMinutes} 分钟评估一次里程碑。`,
      fields: [
        {
          key: 'title',
          label: 'Goal Title',
          labelZh: '目标标题',
          value: parsed.title,
          editable: true,
        },
        {
          key: 'checkIntervalMinutes',
          label: 'Check Interval (Minutes)',
          labelZh: '巡检间隔 (分钟)',
          value: parsed.checkIntervalMinutes,
          editable: true,
        },
        {
          key: 'objective',
          label: 'Objective',
          labelZh: '目标描述',
          value: parsed.objective,
          editable: true,
        },
        {
          key: 'acceptanceCriteria',
          label: 'Acceptance Criteria',
          labelZh: '验收标准',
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
    /(每天|每小时|每周|工作日|定时|cron|every\s+\d+|hourly|daily|weekday)/i.test(text) &&
    (scope === 'all' || scope === 'tasks')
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

  // 0D. Conversational Task Session Creation (/task or /inbox tasks scope)
  const isTaskCommand = /^\/task\b/i.test(rawInput.trim());
  const isTaskNatural =
    /(创建|新建|添加|发起|安排|create|add|start)/i.test(text) &&
    /(新任务|任务|工作会话|task)/i.test(text);
  if (isTaskCommand || scope === 'tasks' || isTaskNatural) {
    const parsed = parseTaskSessionDraft(rawInput.trim());
    return {
      id,
      kind: 'task_create',
      title: `Create Task · ${parsed.title}`,
      titleZh: `创建新任务 · ${parsed.title}`,
      summary: `Create a tracked task in All Tasks bound to "${parsed.harnessKind}".`,
      summaryZh: `将在「全部任务」中创建可追踪任务并绑定「${parsed.harnessKind}」，支持直接打开执行。`,
      fields: [
        {
          key: 'title',
          label: 'Task Title',
          labelZh: '任务标题',
          value: parsed.title,
          editable: true,
        },
        {
          key: 'harnessKind',
          label: 'Harness / CLI',
          labelZh: '执行引擎',
          value: parsed.harnessKind,
          editable: true,
        },
        {
          key: 'modelId',
          label: 'Model (Optional)',
          labelZh: '指定模型 (可选)',
          value: parsed.modelId,
          editable: true,
          placeholder: 'e.g. gemma4:latest',
        },
        {
          key: 'workingDir',
          label: 'Working Directory',
          labelZh: '工作目录',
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
    /(扫描|探测|体检|健康检查|诊断|查看连接|本机引擎|本机\s*cli|cli\s*对端|本地模型|deepseek[\s_-]*harness|qoder|qwen\s*code|codebuddy|workbuddy|taiyi|太一|iflow|trae|kimi\s*cli|scan|probe|diagnose|health\s*check)/i.test(
      text,
    ) &&
    !/https?:\/\/(?!127\.0\.0\.1|localhost)/i.test(text) &&
    !/sk-/i.test(text)
  ) {
    return {
      id,
      kind: 'local_scan',
      title: 'Inspect Runtime & Local Engines',
      titleZh: '一键扫描控制面、Rust 引擎与 15 款本机 CLI',
      summary: 'Probe Java Control Plane, 4 local Rust services, domestic & global CLIs, and local LLMs.',
      summaryZh: '将实时探测远程后端、Rust 4 端口引擎、本机 CLI（太一工作/WorkBuddy/CodeBuddy/Kimi/DeepSeek Harness/Qoder/Qwen/Codex/Gemini/Cursor/OpenCode）与 Ollama/Magpie。',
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
      title: `Connect ${name} Provider`,
      titleZh: `接入模型供应商 · ${name}`,
      summary: `Probe ${baseUrl} and save provider credentials securely.`,
      summaryZh: `将实时探测 ${baseUrl} 的可用模型，并加密保存凭据到模型池。`,
      setupUrl,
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

  // 6. Help fallback
  return {
    id,
    kind: 'help',
    title: 'Conversational Setup & Creation Concierge',
    titleZh: '可用一句话直接接入连接、创建伙伴或新建任务',
    summary:
      'Try "Create companion Arch Advisor using codex", "/task Investigate timeout with opencode", or paste a webhook/API key.',
    summaryZh:
      '例如：「创建一个伙伴「架构守护者」用 codex」「/task 新建任务「排查连接池」用 opencode」「帮我接入飞书机器人」或「扫描本机引擎」。',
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
      message: `Created companion "${created.name}" (${created.defaultHarness}).`,
      messageZh: `已通过对话创建伙伴 / 员工「${created.name}」，绑定引擎 ${created.defaultHarness}。`,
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
      message: `Created task "${created.session.title}" (${created.session.harnessKind}).`,
      messageZh: `已创建任务「${created.session.title}」并加入全部任务列表（引擎 ${created.session.harnessKind}）。`,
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
      message: `Created long-horizon goal "${created.title}" (every ${mins}m).`,
      messageZh: `已创建长期目标「${created.title}」（每 ${mins} 分钟检查进度）。`,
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
