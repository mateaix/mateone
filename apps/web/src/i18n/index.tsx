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
