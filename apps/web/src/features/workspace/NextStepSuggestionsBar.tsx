import { useMemo } from 'react';
import { CornerDownRight } from 'lucide-react';
import { useI18n } from '../../i18n';
import { deriveNextStepSuggestions } from './nextStepSuggestions';

export function NextStepSuggestionsBar({
  content,
  hasChangeSet = false,
  disabled = false,
  onSelectPrompt,
}: {
  content: string;
  hasChangeSet?: boolean;
  disabled?: boolean;
  onSelectPrompt: (prompt: string) => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const suggestions = useMemo(
    () => (disabled ? [] : deriveNextStepSuggestions({ content, hasChangeSet, isZh })),
    [content, hasChangeSet, isZh, disabled],
  );

  if (suggestions.length === 0) return null;

  return (
    <div
      data-testid="next-step-suggestions"
      className="flex flex-wrap items-center gap-1.5 pt-1"
    >
      {suggestions.map((item) => (
        <button
          key={item.id}
          type="button"
          data-testid={`next-step-chip-${item.id}`}
          onClick={() => onSelectPrompt(item.prompt)}
          className="mo-hover inline-flex h-6.5 max-w-full cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'transparent',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <CornerDownRight className="h-3 w-3 shrink-0 opacity-65" />
          <span className="truncate">{item.label}</span>
        </button>
      ))}
    </div>
  );
}
