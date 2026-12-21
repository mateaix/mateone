import { useEffect, useRef, useState } from 'react';
import { Swords } from 'lucide-react';
import { useI18n } from '../../i18n';
import { CompanionAvatar } from './CompanionAvatar';
import { normalizeBotProfile, type RawBotProfile } from './companionTypes';

export const PENDING_COMPANION_PK_KEY = 'mateone.pendingCompanionPk';
export const START_COMPANION_PK_EVENT = 'mateone:start-companion-pk';

export interface PendingCompanionPkPayload {
  leftBotId: string;
  leftBotName: string;
  leftHarness: string;
  leftModel: string | null;
  rightBotId: string;
  rightBotName: string;
  rightHarness: string;
  rightModel: string | null;
  createdAt: number;
}

export function launchCompanionPk(leftBot: RawBotProfile, rightBot: RawBotProfile): void {
  const left = normalizeBotProfile(leftBot);
  const right = normalizeBotProfile(rightBot);
  const payload: PendingCompanionPkPayload = {
    leftBotId: left.id,
    leftBotName: left.name,
    leftHarness: left.defaultHarness,
    leftModel: left.defaultModel,
    rightBotId: right.id,
    rightBotName: right.name,
    rightHarness: right.defaultHarness,
    rightModel: right.defaultModel,
    createdAt: Date.now(),
  };
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(PENDING_COMPANION_PK_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(START_COMPANION_PK_EVENT, { detail: payload }));
    if (window.location.pathname !== '/chat') {
      window.history.pushState({}, '', '/chat');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }
}

export function peekPendingCompanionPk(): PendingCompanionPkPayload | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(PENDING_COMPANION_PK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingCompanionPkPayload;
    if (!parsed?.leftBotId || !parsed?.rightBotId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function consumePendingCompanionPk(): PendingCompanionPkPayload | null {
  const parsed = peekPendingCompanionPk();
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(PENDING_COMPANION_PK_KEY);
    } catch {
      // ignore storage errors
    }
  }
  return parsed;
}

export function CompanionPkPickerPopover({
  sourceBot,
  allBots,
  label,
}: {
  sourceBot: RawBotProfile;
  allBots: RawBotProfile[];
  label?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const opponents = allBots.filter((b) => {
    if (b.id === sourceBot.id) return false;
    return normalizeBotProfile(b).avatar.status !== 'paused';
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (opponents.length === 0) return null;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        data-testid={`companion-pk-btn-${sourceBot.id}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title={t('companionPk.title')}
        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
        style={{
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <Swords className="h-3 w-3 shrink-0" />
        {label !== undefined ? <span>{label}</span> : <span>{t('companionPk.btn')}</span>}
      </button>

      {open && (
        <div
          data-testid="companion-pk-popover"
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 bottom-8 z-40 w-56 space-y-1 rounded-xl border p-1.5 text-xs shadow-lg"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <div
            className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {t('companionPk.pickOpponent', { name: sourceBot.name })}
          </div>
          <div className="max-h-52 space-y-0.5 overflow-y-auto">
            {opponents.map((opp) => {
              const norm = normalizeBotProfile(opp);
              return (
                <button
                  key={opp.id}
                  type="button"
                  data-testid={`companion-pk-opponent-${opp.id}`}
                  onClick={() => {
                    setOpen(false);
                    launchCompanionPk(sourceBot, opp);
                  }}
                  className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                >
                  <div className="h-5 w-5 shrink-0 text-[10px]">
                    <CompanionAvatar emoji={norm.avatar.emoji} color={norm.avatar.color} name={norm.name} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{norm.name}</div>
                    <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {norm.defaultHarness}
                      {norm.defaultModel ? ` · ${norm.defaultModel}` : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
