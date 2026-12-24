import { useEffect, useState } from 'react';
import { Loader2, Wrench } from 'lucide-react';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { useI18n } from '../../i18n';
import { CompanionAvatar } from './CompanionAvatar';

export interface LiveGroupSpeaker {
  botId: string;
  name: string;
  emoji: string | null;
  color: string;
  buffer: string;
  thinking: string;
  engine: string;
  startedAt: number;
  activeTool: string | null;
  toolCount: number;
}

export function BotGroupLiveSpeakerCard({ speaker }: { speaker: LiveGroupSpeaker }) {
  const { t } = useI18n();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [speaker.startedAt]);

  const elapsedSec = Math.max(0.1, (nowMs - speaker.startedAt) / 1000);
  const statusLabel = speaker.activeTool
    ? t('bots.groups.liveRunningTool', { tool: speaker.activeTool })
    : speaker.thinking && !speaker.buffer
      ? t('stream.phaseReasoning')
      : t('bots.groups.thinking');

  return (
    <div data-testid="group-live-speaker-card" className="flex items-start gap-2.5">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
        <CompanionAvatar emoji={speaker.emoji} color={speaker.color} name={speaker.name} live />
      </div>
      <div className="min-w-0 flex-1 text-xs">
        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-semibold">{speaker.name}</span>
          <span
            className="rounded-full px-1.5 py-px font-mono text-[10px]"
            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
          >
            {speaker.engine}
          </span>
          <span
            data-testid="group-live-speaker-status"
            className="inline-flex min-w-0 max-w-full items-center gap-1 text-[10px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {speaker.activeTool ? (
              <Wrench className="h-2.5 w-2.5 shrink-0 animate-pulse" />
            ) : (
              <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin" />
            )}
            <span className="truncate font-mono">{statusLabel}</span>
          </span>
          <span
            data-testid="group-live-speaker-timer"
            className="shrink-0 font-mono text-[10px] tabular-nums"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {elapsedSec.toFixed(1)}s
          </span>
          {speaker.toolCount > 0 && (
            <span
              className="shrink-0 rounded-full border px-1.5 py-px font-mono text-[9.5px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('bots.groups.liveToolsDone', { count: speaker.toolCount })}
            </span>
          )}
        </div>
        {speaker.buffer ? <RichAnswerCard content={speaker.buffer} isStreaming /> : null}
      </div>
    </div>
  );
}
