import { useEffect, useState, type ReactNode } from 'react';
import {
  Menu,
  MessageSquarePlus,
  PanelLeft,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { DesktopWindowControls } from '../DesktopWindowControls';
import { ThemeLanguageControls } from '../ThemeLanguageControls';
import { getMainHeaderLeftPaddingClass, useDesktopChrome } from '../../lib/desktopChrome';

export interface WorkbenchChromeProps {
  onOpenMobileMenu?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
}

export interface UiWorkbenchTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  count?: number;
  countTone?: 'neutral' | 'amber' | 'danger';
  testId?: string;
}

export interface UiWorkbenchAiBarConfig {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  toggleLabel?: string;
  toggleTestId?: string;
  barTestId?: string;
  contextBadge?: string;
  placeholder: string;
  presets?: Array<{ label: string; prompt?: string }>;
  onSubmit: (text: string) => void;
  allowEmptySubmit?: boolean;
}

export interface UiWorkbenchNotice {
  text: string;
  tone?: 'success' | 'warning' | 'error';
  testId?: string;
  onDismiss?: () => void;
}

export interface UiWorkbenchShellProps<T extends string = string> {
  testId?: string;
  headerTestId?: string;
  chrome?: WorkbenchChromeProps;
  icon?: ReactNode;
  title: ReactNode;
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  tabs?: UiWorkbenchTabItem<T>[];
  activeTab?: T;
  onTabChange?: (id: T) => void;
  tabListActiveCheck?: (id: T) => boolean;
  subNavLeftExtra?: ReactNode;
  subNavRight?: ReactNode;
  notice?: UiWorkbenchNotice | null;
  error?: string | null;
  onDismissError?: () => void;
  aiBar?: UiWorkbenchAiBarConfig;
  bodyMode?: 'bleed' | 'scroll';
  bodyClassName?: string;
  children: ReactNode;
}

function noticeToneClasses(tone: UiWorkbenchNotice['tone']): string {
  switch (tone) {
    case 'error':
      return 'bg-red-500/12 text-red-600 dark:text-red-300 border-red-500/25';
    case 'warning':
      return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25';
    default:
      return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
  }
}

function countToneStyle(tone: UiWorkbenchTabItem['countTone']): React.CSSProperties {
  if (tone === 'danger') {
    return { backgroundColor: '#ef4444', color: '#ffffff' };
  }
  if (tone === 'amber') {
    return { backgroundColor: 'rgba(245, 158, 11, 0.16)', color: '#d97706' };
  }
  return { backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' };
}

/**
 * Shared full-bleed workbench chrome used by Database, SSH Ops, API & Testing,
 * Artifacts, and any future MateOne tool view. Centralizes desktop drag header,
 * sidebar collapse toggle, icon well, sub-navigation tab strip, inline ⌘J AI
 * command bar, notice/error strips, and theme/window controls.
 */
export function UiWorkbenchShell<T extends string = string>({
  testId,
  headerTestId,
  chrome,
  icon,
  title,
  headerLeft,
  headerRight,
  tabs,
  activeTab,
  onTabChange,
  tabListActiveCheck,
  subNavLeftExtra,
  subNavRight,
  notice,
  error,
  onDismissError,
  aiBar,
  bodyMode = 'bleed',
  bodyClassName = '',
  children,
}: UiWorkbenchShellProps<T>) {
  const desktopChrome = useDesktopChrome();
  const [aiDraft, setAiDraft] = useState('');

  // Built-in ⌘J / Ctrl+J shortcut to toggle inline AI command bar when enabled
  useEffect(() => {
    if (!aiBar) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        aiBar.onOpenChange(!aiBar.open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aiBar]);

  const showSubNav = Boolean((tabs && tabs.length > 0) || subNavLeftExtra || subNavRight || notice);

  const handleAiSubmit = (override?: string) => {
    if (!aiBar) return;
    const text = (override ?? aiDraft).trim();
    if (!text && !aiBar.allowEmptySubmit) return;
    aiBar.onSubmit(text);
    if (override === undefined) setAiDraft('');
  };

  return (
    <div
      data-testid={testId}
      className="flex h-full min-h-0 w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
    >
      {/* Unified h-12 Desktop Top Header */}
      <header
        data-tauri-drag-region={desktopChrome.dragRegion}
        data-testid={headerTestId}
        className={`flex h-12 shrink-0 items-center justify-between gap-2 border-b pr-3.5 ${getMainHeaderLeftPaddingClass(
          desktopChrome.isMacOverlay,
          Boolean(chrome?.desktopSidebarCollapsed),
        )}`}
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {chrome?.onOpenMobileMenu && (
            <button
              type="button"
              data-tauri-drag-region="false"
              onClick={chrome.onOpenMobileMenu}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border lg:hidden"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              aria-label="打开导航"
            >
              <Menu className="h-4 w-4" />
            </button>
          )}
          {chrome?.desktopSidebarCollapsed && chrome.onToggleDesktopSidebar && (
            <button
              type="button"
              data-tauri-drag-region="false"
              onClick={chrome.onToggleDesktopSidebar}
              className="mo-hover hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border lg:inline-flex"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              title="展开侧边栏"
              aria-label="展开侧边栏"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          {icon && (
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {icon}
            </span>
          )}
          <span
            className="truncate text-[13.5px] font-semibold tracking-[-0.01em]"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            {title}
          </span>

          {headerLeft && (
            <>
              <span
                className="mx-0.5 hidden h-4 w-px shrink-0 sm:inline-block"
                style={{ backgroundColor: 'var(--mo-border-default)' }}
              />
              <div data-tauri-drag-region="false" className="flex min-w-0 items-center gap-1.5">
                {headerLeft}
              </div>
            </>
          )}
        </div>

        <div data-tauri-drag-region="false" className="flex shrink-0 items-center gap-1.5">
          {headerRight}
          {aiBar && (
            <button
              type="button"
              data-testid={aiBar.toggleTestId}
              onClick={() => aiBar.onOpenChange(!aiBar.open)}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors"
              style={{
                borderColor: aiBar.open ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                backgroundColor: aiBar.open ? 'rgba(59,130,246,0.12)' : 'transparent',
                color: aiBar.open ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
              }}
              title={`${aiBar.toggleLabel ?? 'AI 助手'} (⌘J)`}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{aiBar.toggleLabel ?? 'AI 助手'}</span>
            </button>
          )}
          <span
            className="mx-0.5 hidden h-4 w-px shrink-0 sm:inline-block"
            style={{ backgroundColor: 'var(--mo-border-default)' }}
          />
          <ThemeLanguageControls variant="icon" />
          <DesktopWindowControls chrome={desktopChrome} />
        </div>
      </header>

      {/* Polished Sub-navigation Tab Bar */}
      {showSubNav && (
        <div
          className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b px-3"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          <div className="flex h-full min-w-0 items-center gap-0.5 overflow-x-auto">
            {tabs?.map((item) => {
              const active = tabListActiveCheck
                ? tabListActiveCheck(item.id)
                : activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={item.testId}
                  onClick={() => onTabChange?.(item.id)}
                  className="group relative inline-flex h-full shrink-0 cursor-pointer items-center gap-1.5 px-2.5 text-xs font-medium transition-colors"
                  style={{ color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)' }}
                >
                  <span className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 transition-colors group-hover:bg-[var(--mo-bg-hover)]">
                    {item.icon}
                    <span>{item.label}</span>
                    {item.count !== undefined && item.count > 0 && (
                      <span
                        className="rounded-full px-1.5 py-px font-mono text-[10px] font-semibold tabular-nums"
                        style={countToneStyle(item.countTone)}
                      >
                        {item.count}
                      </span>
                    )}
                  </span>
                  {active && (
                    <span
                      className="pointer-events-none absolute bottom-0 left-2.5 right-2.5 h-[2px] rounded-t-full"
                      style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                    />
                  )}
                </button>
              );
            })}
            {subNavLeftExtra}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {notice && (
              <div
                data-testid={notice.testId}
                className={`inline-flex max-w-[300px] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${noticeToneClasses(
                  notice.tone,
                )}`}
              >
                <span className="truncate" title={notice.text}>
                  {notice.text}
                </span>
                {notice.onDismiss && (
                  <button
                    type="button"
                    onClick={notice.onDismiss}
                    aria-label="关闭提示"
                    className="shrink-0 cursor-pointer opacity-70 hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
            {subNavRight}
          </div>
        </div>
      )}

      {/* Collapsible Inline AI Command Bar (⌘J) */}
      {aiBar?.open && (
        <div
          className="shrink-0 border-b px-3 py-2"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          <form
            data-testid={aiBar.barTestId}
            onSubmit={(e) => {
              e.preventDefault();
              handleAiSubmit();
            }}
            className="flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors focus-within:border-[var(--mo-accent-primary)]"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
            }}
          >
            <Sparkles
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--mo-accent-primary)' }}
            />
            {aiBar.contextBadge && (
              <span
                className="shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {aiBar.contextBadge}
              </span>
            )}
            <input
              autoFocus
              value={aiDraft}
              onChange={(e) => setAiDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  aiBar.onOpenChange(false);
                }
              }}
              placeholder={aiBar.placeholder}
              className="min-w-[180px] flex-1 bg-transparent text-[11.5px] outline-none"
              style={{ color: 'var(--mo-fg-primary)' }}
            />
            {aiBar.presets && aiBar.presets.length > 0 && (
              <div className="hidden items-center gap-1 xl:flex">
                {aiBar.presets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleAiSubmit(preset.prompt ?? preset.label)}
                    className="mo-hover cursor-pointer rounded-md border px-2 py-0.5 text-[10.5px] transition-colors"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
            <button
              type="submit"
              disabled={!aiBar.allowEmptySubmit && !aiDraft.trim()}
              className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Send className="h-3 w-3" />
              <span>发送至会话</span>
            </button>
            <button
              type="button"
              onClick={() => aiBar.onOpenChange(false)}
              className="cursor-pointer rounded p-0.5 opacity-60 hover:opacity-100"
              aria-label="收起 AI 栏"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Optional Error Banner */}
      {error && (
        <div
          className="shrink-0 border-b px-3 py-1.5"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          <div className="flex items-start justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-600 dark:text-red-300">
            <span className="min-w-0 flex-1 break-words">{error}</span>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                aria-label="关闭错误提示"
                className="shrink-0 cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content Slot */}
      <div
        className={
          bodyMode === 'bleed'
            ? `flex min-h-0 flex-1 flex-col overflow-hidden ${bodyClassName}`
            : `min-h-0 flex-1 overflow-y-auto p-4 ${bodyClassName}`
        }
      >
        {children}
      </div>
    </div>
  );
}
