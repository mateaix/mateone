import { CompanionAvatar } from '../bots/CompanionAvatar';
import { KeyRound, LayoutGrid, Settings2, Sparkles } from 'lucide-react';
import {
  normalizeBotProfile,
} from '../bots/companionTypes';
import type { BotSummary } from './composerPalette';

function harnessSlugMatchesRoute(harness: string, routeLabel: string): boolean {
  const h = harness.toLowerCase().replace(/[^a-z0-9]/g, '');
  const r = routeLabel.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!h || !r) return true;
  if (r.includes(h) || h.includes(r)) return true;
  if (h === 'claudecode' && r.includes('claude')) return true;
  if (h === 'qoderclicn' && r.includes('qoder')) return true;
  return false;
}

export function CompanionChatBanner({
  bot,
  isZh,
  resolvedRouteLabel,
  onPickStarter,
  onOpenSettings,
  onOpenGlance,
  onOpenInputHandoff,
}: {
  bot: BotSummary;
  isZh: boolean;
  resolvedRouteLabel?: string | null;
  onPickStarter: (prompt: string) => void;
  onOpenSettings?: (botId: string) => void;
  onOpenGlance?: () => void;
  onOpenInputHandoff?: () => void;
}) {
  const norm = normalizeBotProfile(bot);
  const routeSwitched =
    Boolean(resolvedRouteLabel) && !harnessSlugMatchesRoute(norm.defaultHarness, resolvedRouteLabel!);

  return (
    <div
      className="mb-4 w-full rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold"
          >
            <CompanionAvatar emoji={norm.avatar.emoji} color={norm.avatar.color} name={norm.name} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {norm.name}
              </span>
              <span
                data-testid="companion-banner-route-badge"
                className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                title={
                  routeSwitched
                    ? isZh
                      ? `预设引擎 ${norm.defaultHarness} 本机未就绪，已自动切换至 ${resolvedRouteLabel} 执行`
                      : `Configured engine "${norm.defaultHarness}" unavailable locally; auto-routed to ${resolvedRouteLabel}`
                    : undefined
                }
              >
                {norm.defaultHarness}
                {norm.defaultModel ? ` · ${norm.defaultModel}` : ''}
                {routeSwitched ? ` → ${resolvedRouteLabel}` : ''}
              </span>
              {norm.capabilities.permissionPolicy !== 'default' && (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px]"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                >
                  {norm.capabilities.permissionPolicy === 'plan'
                    ? isZh
                      ? '规划只读'
                      : 'Plan Only'
                    : isZh
                      ? '自动应用'
                      : 'Auto Edit'}
                </span>
              )}
            </div>
            {(norm.rolePrompt || norm.systemInstructions) && (
              <p
                className="mt-1 line-clamp-2 text-xs leading-relaxed"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {norm.rolePrompt || norm.systemInstructions}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenGlance && (
            <button
              type="button"
              onClick={onOpenGlance}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <LayoutGrid className="h-3 w-3" />
              <span>{isZh ? '一览' : 'Glance'}</span>
            </button>
          )}
          {onOpenInputHandoff && (
            <button
              type="button"
              onClick={onOpenInputHandoff}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <KeyRound className="h-3 w-3" />
              <span>{isZh ? '安全输入' : 'Secret'}</span>
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => onOpenSettings(norm.id)}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <Settings2 className="h-3 w-3" />
              <span>{isZh ? '设置伙伴' : 'Settings'}</span>
            </button>
          )}
        </div>
      </div>

      {norm.avatar.starterPrompts.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {norm.avatar.starterPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onPickStarter(prompt)}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">{prompt}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
