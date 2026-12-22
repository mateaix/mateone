import { useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowUp } from 'lucide-react';
import { useI18n } from '../../i18n';

export interface UserPromptPosition {
  id: string;
  top: number;
  bottom: number;
  preview: string;
}

export function findScrolledPastUserMessage(
  items: ReadonlyArray<UserPromptPosition>,
  containerTop: number,
  thresholdPx = 24,
): { id: string; preview: string } | null {
  let latest: { id: string; preview: string } | null = null;
  for (const item of items) {
    if (item.bottom < containerTop - thresholdPx) {
      latest = { id: item.id, preview: item.preview };
    }
  }
  return latest;
}

export function PrevMessageJumpChip({
  scrollRef,
  userMessages,
  resetKey,
  onJump,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  userMessages: ReadonlyArray<{ id: string; preview: string }>;
  resetKey: string | null;
  onJump: (msgId: string) => void;
}) {
  const { t } = useI18n();
  const [target, setTarget] = useState<{ id: string; preview: string } | null>(null);
  const suppressedUntilRef = useRef(0);

  useEffect(() => {
    setTarget(null);
    suppressedUntilRef.current = 0;
  }, [resetKey]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || userMessages.length === 0) {
      setTarget(null);
      return;
    }

    let rafId = 0;
    const previewMap = new Map(userMessages.map((u) => [u.id, u.preview]));

    const measure = () => {
      rafId = 0;
      if (Date.now() < suppressedUntilRef.current) return;
      const containerTop = scroller.getBoundingClientRect().top;
      const nodes = scroller.querySelectorAll<HTMLElement>('[data-role="user"][data-msg-id]');
      const positions: UserPromptPosition[] = [];
      nodes.forEach((node) => {
        const id = node.getAttribute('data-msg-id');
        if (!id || !previewMap.has(id)) return;
        const rect = node.getBoundingClientRect();
        positions.push({
          id,
          top: rect.top,
          bottom: rect.bottom,
          preview: previewMap.get(id) ?? '',
        });
      });
      const hit = findScrolledPastUserMessage(positions, containerTop);
      setTarget((cur) => (cur?.id === hit?.id ? cur : hit));
    };

    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(measure);
    };

    schedule();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [scrollRef, userMessages, resetKey]);

  if (!target) return null;

  return (
    <button
      type="button"
      data-testid="prev-message-jump-chip"
      title={target.preview || t('msg.backToPrompt')}
      aria-label={t('msg.backToPrompt')}
      onClick={() => {
        suppressedUntilRef.current = Date.now() + 450;
        setTarget(null);
        onJump(target.id);
      }}
      className="mo-hover pointer-events-auto absolute left-4 top-3 z-20 inline-flex h-7 max-w-[220px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium shadow-sm backdrop-blur-xs transition-opacity"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-border-default)',
        color: 'var(--mo-fg-secondary)',
      }}
    >
      <ArrowUp className="h-3 w-3 shrink-0" />
      <span className="truncate">{t('msg.backToPrompt')}</span>
    </button>
  );
}
