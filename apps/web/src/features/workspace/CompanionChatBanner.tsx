import { Settings2, Sparkles } from 'lucide-react';
import {
  normalizeBotProfile,
  resolveCompanionColorPreset,
} from '../bots/companionTypes';
import type { BotSummary } from './composerPalette';

export function CompanionChatBanner({
  bot,
  isZh,
  onPickStarter,
  onOpenSettings,
}: {
  bot: BotSummary;
  isZh: boolean;
  onPickStarter: (prompt: string) => void;
  onOpenSettings?: (botId: string) => void;
}) {
  const norm = normalizeBotProfile(bot);
  const color = resolveCompanionColorPreset(norm.avatar.color);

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
            style={{ backgroundColor: color.bg, color: color.fg }}
          >
            {norm.avatar.emoji || norm.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {norm.name}
              </span>
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
              >
                {norm.defaultHarness}
                {norm.defaultModel ? ` · ${norm.defaultModel}` : ''}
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

        {onOpenSettings && (
          <button
            type="button"
            onClick={() => onOpenSettings(norm.id)}
            className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <Settings2 className="h-3 w-3" />
            <span>{isZh ? '设置伙伴' : 'Settings'}</span>
          </button>
        )}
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
