import { useState } from 'react';
import {
  ClipboardCheck,
  FileJson,
  FlaskConical,
  Menu,
  MessageSquarePlus,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { DesktopWindowControls } from '../../components/DesktopWindowControls';
import { ThemeLanguageControls } from '../../components/ThemeLanguageControls';
import { getMainHeaderLeftPaddingClass, useDesktopChrome } from '../../lib/desktopChrome';
import { ApiRequestRunnerPanel } from './ApiRequestRunnerPanel';
import { QaAcceptancePanel } from './QaAcceptancePanel';

export interface ApiTestWorkbenchViewProps {
  onOpenMobileMenu?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  onAttachToChat?: (prompt: string) => void;
}

type StudioTab = 'runner' | 'har' | 'prd';

export function ApiTestWorkbenchView({
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onAttachToChat,
}: ApiTestWorkbenchViewProps) {
  const chrome = useDesktopChrome();
  const [tab, setTab] = useState<StudioTab>('runner');
  const [runnerSidebarOpen, setRunnerSidebarOpen] = useState(true);
  const [aiBarOpen, setAiBarOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState('');
  const [prefill, setPrefill] = useState<{
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
    nonce: number;
  } | null>(null);

  const navTabs: Array<{ id: StudioTab; label: string; icon: typeof FlaskConical; testId: string }> = [
    { id: 'runner', label: 'API 调试与契约', icon: FlaskConical, testId: 'api-tab-runner' },
    { id: 'har', label: 'HAR 抓包与接口对比', icon: FileJson, testId: 'api-tab-har' },
    { id: 'prd', label: 'PRD 验收清单', icon: ClipboardCheck, testId: 'api-tab-prd' },
  ];

  const handleSubmitAi = (customText?: string) => {
    if (!onAttachToChat) return;
    const q = (customText ?? aiDraft).trim();
    if (!q) return;
    onAttachToChat(`【接口与测试】${q}`);
    if (!customText) setAiDraft('');
  };

  return (
    <div
      data-testid="api-test-workbench-view"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
    >
      {/* Unified Top Header (aligned with GitStudioView, DatabaseWorkbenchView & SshOpsWorkbenchView) */}
      <header
        data-tauri-drag-region={chrome.dragRegion}
        data-testid="api-workbench-header"
        className={`flex h-12 shrink-0 items-center justify-between gap-2 border-b pr-4 ${getMainHeaderLeftPaddingClass(chrome.isMacOverlay, Boolean(desktopSidebarCollapsed))}`}
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:hidden"
              style={{ borderColor: 'var(--mo-border-default)' }}
              aria-label="打开导航"
            >
              <Menu className="h-4 w-4" />
            </button>
          )}
          {desktopSidebarCollapsed && onToggleDesktopSidebar && (
            <button
              type="button"
              onClick={onToggleDesktopSidebar}
              className="mo-hover hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:inline-flex"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              title="展开侧边栏"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          <FlaskConical className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-primary)' }} />
          <span className="truncate text-sm font-semibold">接口与测试</span>
          <span
            className="mx-1 hidden h-4 w-px shrink-0 md:inline-block"
            style={{ backgroundColor: 'var(--mo-border-default)' }}
          />
          <span
            className="hidden shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10.5px] md:inline-flex"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            HTTP · cURL · OpenAPI · HAR · PRD
          </span>
        </div>

        <div data-tauri-drag-region="false" className="flex shrink-0 items-center gap-1.5">
          {onAttachToChat && (
            <button
              type="button"
              data-testid="api-header-ai-ask"
              onClick={() => setAiBarOpen((v) => !v)}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
              style={{
                borderColor: aiBarOpen ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                backgroundColor: aiBarOpen ? 'rgba(59,130,246,0.12)' : 'transparent',
                color: aiBarOpen ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
              }}
              title="展开/收起 AI 问接口快捷栏"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">AI 问接口</span>
            </button>
          )}
          <ThemeLanguageControls variant="icon" />
          <DesktopWindowControls chrome={chrome} />
        </div>
      </header>

      {/* Compact Sub-navigation Bar */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3"
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
      >
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {navTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => setTab(item.id)}
                className="relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors"
                style={{
                  borderColor: active ? 'var(--mo-fg-primary)' : 'transparent',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {tab === 'runner' && (
          <button
            type="button"
            data-testid="api-toggle-sidebar-btn"
            onClick={() => setRunnerSidebarOpen((v) => !v)}
            title={runnerSidebarOpen ? '收起集合与历史栏' : '展开集合与历史栏'}
            className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {runnerSidebarOpen ? (
              <PanelLeftClose className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Collapsible Inline AI Bar */}
      {aiBarOpen && onAttachToChat && (
        <form
          data-testid="api-nl-ask-bar"
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmitAi();
          }}
          className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
          <input
            autoFocus
            value={aiDraft}
            onChange={(e) => setAiDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setAiBarOpen(false);
            }}
            placeholder="描述接口问题或测试需求，一键交给会话生成用例与排查（Enter 发送）..."
            className="min-w-[180px] flex-1 bg-transparent text-[11.5px] outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
          <div className="hidden items-center gap-1 xl:flex">
            {[
              '生成边界与异常用例',
              '排查接口安全与鉴权',
              '根据接口生成 TypeScript 类型',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleSubmitAi(preset)}
                className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {preset}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={!aiDraft.trim()}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Send className="h-3 w-3" />
            <span>发送至会话</span>
          </button>
          <button
            type="button"
            onClick={() => setAiBarOpen(false)}
            className="cursor-pointer rounded p-0.5 opacity-60 hover:opacity-100"
            aria-label="收起 AI 问接口栏"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      )}

      {/* Body */}
      {tab === 'runner' ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <ApiRequestRunnerPanel
            fullHeight
            sidebarOpen={runnerSidebarOpen}
            prefill={prefill}
            onAttachToChat={onAttachToChat}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mx-auto w-full max-w-6xl">
            {tab === 'har' && (
              <QaAcceptancePanel
                mode="har"
                onAttachToChat={onAttachToChat}
                onSendToApiRunner={(req) => {
                  setPrefill({ ...req, nonce: Date.now() });
                  setTab('runner');
                }}
              />
            )}
            {tab === 'prd' && (
              <QaAcceptancePanel mode="prd" onAttachToChat={onAttachToChat} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
