import { useState } from 'react';
import {
  ClipboardCheck,
  FileJson,
  FlaskConical,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { UiWorkbenchShell, type WorkbenchChromeProps } from '../../components/ui';
import { ApiRequestRunnerPanel } from './ApiRequestRunnerPanel';
import { QaAcceptancePanel } from './QaAcceptancePanel';

export interface ApiTestWorkbenchViewProps extends WorkbenchChromeProps {
  onAttachToChat?: (prompt: string) => void;
}

type StudioTab = 'runner' | 'har' | 'prd';

export function ApiTestWorkbenchView({
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onAttachToChat,
}: ApiTestWorkbenchViewProps) {
  const [tab, setTab] = useState<StudioTab>('runner');
  const [runnerSidebarOpen, setRunnerSidebarOpen] = useState(true);
  const [aiBarOpen, setAiBarOpen] = useState(false);
  const [prefill, setPrefill] = useState<{
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
    nonce: number;
  } | null>(null);

  return (
    <UiWorkbenchShell<StudioTab>
      testId="api-test-workbench-view"
      headerTestId="api-workbench-header"
      chrome={{ onOpenMobileMenu, desktopSidebarCollapsed, onToggleDesktopSidebar }}
      icon={<FlaskConical className="h-3.5 w-3.5" />}
      title="接口与测试"
      headerLeft={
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
      }
      tabs={[
        { id: 'runner', label: 'API 调试与契约', icon: <FlaskConical className="h-3.5 w-3.5" />, testId: 'api-tab-runner' },
        { id: 'har', label: 'HAR 抓包与接口对比', icon: <FileJson className="h-3.5 w-3.5" />, testId: 'api-tab-har' },
        { id: 'prd', label: 'PRD 验收清单', icon: <ClipboardCheck className="h-3.5 w-3.5" />, testId: 'api-tab-prd' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      subNavRight={
        tab === 'runner' ? (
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
        ) : undefined
      }
      aiBar={
        onAttachToChat
          ? {
              open: aiBarOpen,
              onOpenChange: setAiBarOpen,
              toggleLabel: 'AI 问接口',
              toggleTestId: 'api-header-ai-ask',
              barTestId: 'api-nl-ask-bar',
              placeholder: '描述接口问题或测试需求，一键交给会话生成用例与排查（Enter 发送）...',
              presets: [
                { label: '生成边界与异常用例' },
                { label: '排查接口安全与鉴权' },
                { label: '根据接口生成 TypeScript 类型' },
              ],
              onSubmit: (q) => onAttachToChat(`【接口与测试】${q}`),
            }
          : undefined
      }
      bodyMode={tab === 'runner' ? 'bleed' : 'scroll'}
    >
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
      )}
    </UiWorkbenchShell>
  );
}
