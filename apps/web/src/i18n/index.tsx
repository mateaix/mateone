import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiRequest, setApiLocale, type LocaleCode } from '../lib/api';

export interface LocaleOption {
  code: LocaleCode;
  displayName: string;
  primary: boolean;
}

export const SUPPORTED_LOCALES: LocaleOption[] = [
  { code: 'en', displayName: 'English', primary: true },
  { code: 'zh-CN', displayName: '简体中文', primary: false },
  { code: 'ja', displayName: '日本語', primary: false },
  { code: 'es', displayName: 'Español', primary: false },
];

type Dictionary = Record<string, string>;

const FALLBACK_MESSAGES: Record<LocaleCode, Dictionary> = {
  en: {
    'app.title': 'MateOne',
    'app.tagline': 'Multi-platform AI Agent Workspace',
    'auth.signIn': 'Sign In',
    'auth.register': 'Create Account',
    'auth.skipLogin': 'Continue Locally (Skip Login)',
    'auth.username': 'Username',
    'auth.email': 'Email',
    'auth.password': 'Password',
    'auth.displayName': 'Display Name',
    'auth.signOut': 'Sign Out',
    'auth.localBadge': 'Local Mode',
    'nav.inbox': 'Inbox',
    'nav.chat': 'Workspace',
    'nav.models': 'Models & Pool',
    'nav.devices': 'Devices',
    'nav.orca': 'Orca Teams',
    'nav.prs': 'Pull Requests',
    'nav.scheduler': 'Automations',
    'nav.goals': 'Goals',
    'nav.memory': 'Memory',
    'nav.im': 'IM Hub',
    'nav.bots': 'Companions',
    'nav.skills': 'SkillHub',
    'nav.workflows': 'Workflows',
    'nav.admin': 'Enterprise',
    'nav.settings': 'Settings',
    'theme.dark': 'Dark',
    'theme.light': 'Light',
    'theme.system': 'System',
    'theme.oled': 'Midnight OLED',
    'theme.hcDark': 'High Contrast Dark',
    'dashboard.welcome': 'Welcome to MateOne Workspace',
    'dashboard.subtitle': 'Rust multi-platform engine + Java DDD (Spring Boot 4.2 + Spring AI 2.1 + AgentScope) + React 19.',
    'dashboard.parityStatus': 'Cindy 1:1 Parity Progress',
    'dashboard.harnessesTitle': 'Available Agent Harnesses',
    'common.refresh': 'Refresh',
    'common.new': 'New',
    'common.send': 'Send',
    'common.delete': 'Delete',
    'common.stop': 'Stop',
    'inbox.title': 'Task Inbox',
    'inbox.newTitlePlaceholder': 'New task title...',
    'inbox.searchPlaceholder': 'Search messages...',
    'inbox.tab.inbox': 'Inbox',
    'inbox.tab.working': 'Working',
    'inbox.tab.snoozed': 'Snoozed',
    'inbox.tab.archived': 'Archived',
    'inbox.empty': 'No tasks in',
    'inbox.selectPrompt': 'Select or create a task to open the multi-harness inbox.',
    'inbox.openWorkspace': 'Open in Workspace',
    'inbox.done': 'Done',
    'inbox.snooze': 'Snooze',
    'inbox.archive': 'Archive',
    'inbox.share': 'Share',
    'workspace.title': 'IDE Workspace',
    'workspace.subtitle': 'Live SSE LLM / Harness streaming + File Browser + Git Diff + Guarded Terminal',
    'workspace.sessions': 'Sessions',
    'workspace.newTaskPlaceholder': 'Task title...',
    'workspace.cwdPlaceholder': 'Working directory (e.g. .)',
    'workspace.providerAuto': 'Auto (Configured or Local Ollama)',
    'workspace.providerFallback': 'Harness Fallback Only',
    'workspace.modelPlaceholder': 'Model ID (optional override)',
    'workspace.streaming': 'Streaming...',
    'workspace.liveBadge': 'Live LLM',
    'workspace.fallbackBadge': 'Harness Sim',
    'workspace.emptyMessages': 'Send a message to start streaming from Live LLM / Local Ollama or Agent Harness.',
    'workspace.tab.files': 'Files',
    'workspace.tab.diff': 'Diff',
    'workspace.tab.terminal': 'Terminal',
    'workspace.filesRootPlaceholder': 'Workspace root path',
    'workspace.filesFilterPlaceholder': 'Fuzzy filter files...',
    'workspace.selectFileHint': 'Select a file from the tree to preview contents.',
    'workspace.diffUnstaged': 'Unstaged',
    'workspace.diffStaged': 'Staged',
    'workspace.diffClean': 'Working tree clean (no changes).',
    'workspace.terminalPlaceholder': 'Enter command (e.g. git status -s)...',
    'workspace.terminalRun': 'Run',
    'workspace.terminalBlocked': 'Command blocked by safety policy',
    'models.title': 'Models, Protocol Bridge & Subscription Pool',
    'models.subtitle': 'Anthropic ↔ OpenAI Responses ↔ Chat Completions zero-copy Rust bridge + AES-GCM vaulted providers',
    'models.usage.requests': 'Total Requests',
    'models.usage.input': 'Input Tokens',
    'models.usage.output': 'Output Tokens',
    'models.usage.cost': 'Estimated Cost (USD)',
    'models.local.title': 'Local Model Discovery (Ollama / LM Studio / llama.cpp)',
    'models.local.scan': 'Scan Local Runtimes',
    'models.local.import': 'One-Click Import',
    'models.local.imported': 'Imported',
    'models.local.empty': 'Click "Scan Local Runtimes" to probe 127.0.0.1:11434 / 1234 / 8088.',
    'models.builtin.title': 'Built-in Model Providers',
    'models.custom.title': 'Custom Providers (Vaulted)',
    'models.custom.add': 'Add Provider',
    'models.custom.empty': 'No custom BYOK providers configured yet. Add an OpenAI/Anthropic-compatible endpoint above.',
    'models.subs.title': 'Subscription Pool & Smart Selection',
    'models.subs.add': 'Add Subscription',
    'models.subs.testBest': 'Test Best',
    'models.subs.empty': 'No subscription accounts in pool yet. Add an OAuth/plan subscription above for quota-aware routing.',
    'im.title': '7-Platform IM Gateway Hub',
    'im.subtitle': 'Feishu/Lark, DingTalk, WeCom, Personal WeChat (iLink), Slack Duplex, Telegram, and Discord routing with auto-chunking.',
    'im.bindTitle': 'Bind IM Channel',
    'im.bindBtn': 'Bind Channel',
    'im.boundChannels': 'Bound Channels',
    'im.testConn': 'Test Connection',
    'im.sendOutbound': 'Send Outbound',
    'im.simulateInbound': 'Simulate Inbound',
    'view.bots.title': 'Companion Profiles & Versioning',
    'view.devices.title': 'Devices, DeviceLink, SSH & Cloud Computers',
    'view.orca.title': 'Orca Multi-Agent Teams',
    'view.prs.title': 'PR Autonomous Follow-up Tracker',
    'view.scheduler.title': 'Autonomous Scheduler & Cron Runs',
    'view.goals.title': 'Long-Term Session Goals',
    'view.memory.title': 'Persistent Memory & Graph Recall',
    'view.skills.title': 'SkillHub, Plugins & MCP Marketplace',
    'view.workflows.title': 'Visual Workflow DAG Engine',
    'view.admin.title': 'Enterprise RBAC, Audit & Memory Graph',
    'view.settings.title': 'Account Preferences & Context Budget',
    'chat.newChat': 'New Chat',
    'chat.welcomeTitle': 'How can I help you today?',
    'chat.welcomeSubtitle': 'Type directly to start chatting, switch Agent Harnesses mid-thread, or open Files, Git Diff & Terminal on the right.',
    'chat.inputPlaceholder': 'Message MateOne... (Enter to send, Shift+Enter for new line)',
    'chat.searchSessions': 'Search chats...',
    'chat.noSessions': 'No conversations yet',
    'chat.toggleHistory': 'History',
    'chat.toggleInspector': 'Workspace Tools',
    'chat.copy': 'Copy',
    'chat.copied': 'Copied',
    'chat.starter1': 'Explain the Rust + Java 4-layer architecture of this project',
    'chat.starter2': 'Summarize current Git status and recent changes in this repo',
    'chat.starter3': 'Write a clean unit test or refactor plan for agent-runtime',
    'chat.starter4': 'Draft a step-by-step release checklist for MateOne v1.0',
  },
  'zh-CN': {
    'app.title': 'MateOne',
    'app.tagline': '多端 AI Agent 工作空间',
    'auth.signIn': '登录',
    'auth.register': '注册账号',
    'auth.skipLogin': '跳过登录（本机模式）',
    'auth.username': '用户名',
    'auth.email': '邮箱',
    'auth.password': '密码',
    'auth.displayName': '显示名称',
    'auth.signOut': '退出登录',
    'auth.localBadge': '本地模式',
    'nav.inbox': '收件箱',
    'nav.chat': '工作区',
    'nav.models': '模型与订阅池',
    'nav.devices': '设备互联',
    'nav.orca': 'Orca 团队',
    'nav.prs': 'PR 跟踪',
    'nav.scheduler': '自动化调度',
    'nav.goals': '长期目标',
    'nav.memory': '持久记忆',
    'nav.im': 'IM 渠道中心',
    'nav.bots': '智能体伙伴',
    'nav.skills': 'SkillHub 插件',
    'nav.workflows': '工作流 DAG',
    'nav.admin': '企业治理',
    'nav.settings': '系统设置',
    'theme.dark': '暗黑模式',
    'theme.light': '浅色模式',
    'theme.system': '跟随系统',
    'theme.oled': '极夜 OLED',
    'theme.hcDark': '高对比暗黑',
    'dashboard.welcome': '欢迎使用 MateOne 工作空间',
    'dashboard.subtitle': 'Rust 多端引擎 + Java DDD（Spring Boot 4.2 + Spring AI 2.1 + AgentScope）+ React 19。',
    'dashboard.parityStatus': 'Cindy 1:1 对标进度',
    'dashboard.harnessesTitle': '可用 Agent 引擎',
    'common.refresh': '刷新',
    'common.new': '新建',
    'common.send': '发送',
    'common.delete': '删除',
    'common.stop': '停止',
    'inbox.title': '任务收件箱',
    'inbox.newTitlePlaceholder': '输入新任务标题...',
    'inbox.searchPlaceholder': '全文搜索会话消息...',
    'inbox.tab.inbox': '收件箱',
    'inbox.tab.working': '进行中',
    'inbox.tab.snoozed': '已延后',
    'inbox.tab.archived': '已归档',
    'inbox.empty': '当前分组暂无任务：',
    'inbox.selectPrompt': '选择或创建一个任务以查看详情并分配多引擎。',
    'inbox.openWorkspace': '在工作区打开',
    'inbox.done': '完成',
    'inbox.snooze': '延后',
    'inbox.archive': '归档',
    'inbox.share': '分享',
    'workspace.title': 'IDE 工作区',
    'workspace.subtitle': '大模型 / Agent 实时 SSE 流式对话 + 工作区文件树 + Git Diff + 受控终端',
    'workspace.sessions': '会话列表',
    'workspace.newTaskPlaceholder': '新工作区任务标题...',
    'workspace.cwdPlaceholder': '工作目录（如 . 或仓库绝对路径）',
    'workspace.providerAuto': '自动（已配置 Provider 或本地 Ollama）',
    'workspace.providerFallback': '仅本地 Harness 引擎',
    'workspace.modelPlaceholder': '模型 ID（可选覆盖）',
    'workspace.streaming': '流式输出中...',
    'workspace.liveBadge': '真实大模型',
    'workspace.fallbackBadge': '引擎模拟',
    'workspace.emptyMessages': '发送指令即可通过已配置 API / 本地 Ollama 或 Agent Harness 流式响应。',
    'workspace.tab.files': '文件',
    'workspace.tab.diff': 'Diff 变更',
    'workspace.tab.terminal': '终端',
    'workspace.filesRootPlaceholder': '工作区根目录',
    'workspace.filesFilterPlaceholder': '模糊检索文件路径...',
    'workspace.selectFileHint': '点击左侧文件树中的文件预览源码。',
    'workspace.diffUnstaged': '未暂存',
    'workspace.diffStaged': '已暂存',
    'workspace.diffClean': '工作区干净，暂无 Git 变更。',
    'workspace.terminalPlaceholder': '输入受控命令（如 git status -s）...',
    'workspace.terminalRun': '执行',
    'workspace.terminalBlocked': '命令已被安全策略拦截',
    'models.title': '模型目录、协议桥接与订阅池',
    'models.subtitle': 'Anthropic ↔ OpenAI Responses ↔ Chat Completions 零拷贝 Rust 协议桥 + AES-GCM 密钥保险库',
    'models.usage.requests': '总请求数',
    'models.usage.input': '输入 Tokens',
    'models.usage.output': '输出 Tokens',
    'models.usage.cost': '预估花费 (USD)',
    'models.local.title': '本机模型探测（Ollama / LM Studio / llama.cpp）',
    'models.local.scan': '扫描本机模型',
    'models.local.import': '一键导入',
    'models.local.imported': '已导入',
    'models.local.empty': '点击“扫描本机模型”探测 127.0.0.1:11434 / 1234 / 8088 本地推理服务。',
    'models.builtin.title': '内置模型厂商目录',
    'models.custom.title': '自定义 Provider（密钥加密）',
    'models.custom.add': '添加 Provider',
    'models.custom.empty': '暂未配置自定义 BYOK Provider，可在上方表单添加 OpenAI / Anthropic / Ollama 接口。',
    'models.subs.title': '订阅池与智能优选路由',
    'models.subs.add': '添加订阅账号',
    'models.subs.testBest': '优选测试',
    'models.subs.empty': '订阅池暂无账号，可在上方添加订阅用于配额与冷却时间感知路由。',
    'im.title': '7 平台 IM 渠道中心',
    'im.subtitle': '支持飞书/Lark、钉钉、企业微信、个人微信 (iLink)、Slack、Telegram、Discord 自动分片与双向路由。',
    'im.bindTitle': '绑定 IM 渠道',
    'im.bindBtn': '绑定渠道',
    'im.boundChannels': '已绑定渠道',
    'im.testConn': '连通性测试',
    'im.sendOutbound': '发送出站消息',
    'im.simulateInbound': '模拟入站消息',
    'view.bots.title': '智能体伙伴档案与版本管理',
    'view.devices.title': '设备互联、DeviceLink、SSH 与云电脑',
    'view.orca.title': 'Orca 多智能体协作团队',
    'view.prs.title': 'PR 自动跟踪与 Review 门禁',
    'view.scheduler.title': '自动化调度与定时任务',
    'view.goals.title': '长期目标与 Checkpoint 检查点',
    'view.memory.title': '持久记忆库与图谱召回',
    'view.skills.title': 'SkillHub 技能、插件与 MCP 市场',
    'view.workflows.title': '可视化工作流 DAG 引擎',
    'view.admin.title': '企业级 RBAC、审计日志与记忆图谱',
    'view.settings.title': '账号偏好与上下文预算',
    'chat.newChat': '新建对话',
    'chat.welcomeTitle': '今天想一起完成什么？',
    'chat.welcomeSubtitle': '直接在下方输入即可开聊，支持随时切换 Agent 引擎，并可在右侧展开文件树、Git Diff 与受控终端。',
    'chat.inputPlaceholder': '给 MateOne 发消息...（Enter 发送，Shift+Enter 换行）',
    'chat.searchSessions': '搜索历史会话...',
    'chat.noSessions': '暂无历史会话',
    'chat.toggleHistory': '会话列表',
    'chat.toggleInspector': '代码与终端',
    'chat.copy': '复制',
    'chat.copied': '已复制',
    'chat.starter1': '帮我梳理当前项目的 Rust + Java 四层架构设计',
    'chat.starter2': '分析当前仓库的 Git 状态与近期代码变更',
    'chat.starter3': '为 agent-runtime 编写单元测试与性能优化建议',
    'chat.starter4': '制定一份 MateOne 版本发布检查清单',
  },
  ja: {
    'app.title': 'MateOne',
    'app.tagline': 'マルチプラットフォーム AI エージェント',
    'auth.signIn': 'サインイン',
    'auth.register': 'アカウント作成',
    'auth.skipLogin': 'ログインをスキップ（ローカル）',
    'auth.username': 'ユーザー名',
    'auth.email': 'メール',
    'auth.password': 'パスワード',
    'auth.displayName': '表示名',
    'auth.signOut': 'サインアウト',
    'auth.localBadge': 'ローカル',
    'nav.inbox': '受信トレイ',
    'nav.chat': 'ワークスペース',
    'nav.models': 'モデルとプール',
    'nav.devices': 'デバイス',
    'nav.orca': 'Orca チーム',
    'nav.prs': 'PR 追跡',
    'nav.scheduler': '自動化',
    'nav.goals': '目標',
    'nav.memory': 'メモリ',
    'nav.im': 'IM ハブ',
    'nav.bots': 'コンパニオン',
    'nav.skills': 'SkillHub',
    'nav.workflows': 'ワークフロー',
    'nav.admin': 'エンタープライズ',
    'nav.settings': '設定',
    'theme.dark': 'ダーク',
    'theme.light': 'ライト',
    'theme.system': 'システム',
    'theme.oled': 'ミッドナイト OLED',
    'theme.hcDark': 'ハイコントラスト',
    'dashboard.welcome': 'MateOne ワークスペースへようこそ',
    'dashboard.subtitle': 'Rust マルチプラットフォーム + Java DDD (Spring Boot 4.2 + Spring AI 2.1 + AgentScope) + React 19。',
    'dashboard.parityStatus': 'Cindy 1:1 互換進捗',
    'dashboard.harnessesTitle': '利用可能な Harness',
  },
  es: {
    'app.title': 'MateOne',
    'app.tagline': 'Espacio de trabajo IA multiplataforma',
    'auth.signIn': 'Iniciar sesión',
    'auth.register': 'Crear cuenta',
    'auth.skipLogin': 'Continuar localmente (Omitir)',
    'auth.username': 'Usuario',
    'auth.email': 'Correo',
    'auth.password': 'Contraseña',
    'auth.displayName': 'Nombre',
    'auth.signOut': 'Cerrar sesión',
    'auth.localBadge': 'Modo local',
    'nav.inbox': 'Bandeja',
    'nav.chat': 'Espacio',
    'nav.models': 'Modelos y Pool',
    'nav.devices': 'Dispositivos',
    'nav.orca': 'Equipos Orca',
    'nav.prs': 'Pull Requests',
    'nav.scheduler': 'Automatización',
    'nav.goals': 'Metas',
    'nav.memory': 'Memoria',
    'nav.im': 'Centro IM',
    'nav.bots': 'Compañeros',
    'nav.skills': 'SkillHub',
    'nav.workflows': 'Flujos DAG',
    'nav.admin': 'Empresa',
    'nav.settings': 'Ajustes',
    'theme.dark': 'Oscuro',
    'theme.light': 'Claro',
    'theme.system': 'Sistema',
    'theme.oled': 'OLED Medianoche',
    'theme.hcDark': 'Alto Contraste',
    'dashboard.welcome': 'Bienvenido a MateOne',
    'dashboard.subtitle': 'Motor Rust multiplataforma + Java DDD (Spring Boot 4.2 + Spring AI 2.1 + AgentScope) + React 19.',
    'dashboard.parityStatus': 'Progreso de paridad Cindy 1:1',
    'dashboard.harnessesTitle': 'Motores Harness disponibles',
  },
};

interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
  t: (key: string) => string;
  locales: LocaleOption[];
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<LocaleCode>(() => {
    try {
      const saved = localStorage.getItem('mateone.locale') as LocaleCode | null;
      if (saved && SUPPORTED_LOCALES.some((l) => l.code === saved)) {
        return saved;
      }
    } catch {
      // default to English primary
    }
    return 'en';
  });

  const [remoteMessages, setRemoteMessages] = useState<Dictionary>({});

  const setLocale = useCallback((next: LocaleCode) => {
    setLocaleState(next);
    setApiLocale(next);
    document.documentElement.lang = next;
    try {
      localStorage.setItem('mateone.locale', next);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setApiLocale(locale);
    document.documentElement.lang = locale;
    apiRequest<{ messages: Dictionary }>(`/api/v1/i18n/messages?locale=${encodeURIComponent(locale)}`)
      .then((res) => setRemoteMessages(res.messages || {}))
      .catch(() => {
        // Offline / pre-backend fallback uses built-in dictionary cleanly
      });
  }, [locale]);

  const t = useCallback(
    (key: string) =>
      FALLBACK_MESSAGES[locale]?.[key] ??
      remoteMessages[key] ??
      FALLBACK_MESSAGES.en[key] ??
      key,
    [locale, remoteMessages],
  );

  const value = useMemo(
    () => ({ locale, setLocale, t, locales: SUPPORTED_LOCALES }),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside I18nProvider');
  }
  return ctx;
}
