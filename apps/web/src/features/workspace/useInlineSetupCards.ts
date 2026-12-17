import { useState } from 'react';
import { useI18n } from '../../i18n';
import {
  executeSetupPlan,
  isConversationalSetupPrompt,
  parseSetupIntent,
} from '../../lib/setupConcierge';
import type { SetupDraftPlan } from '../../lib/setupConcierge';
import type { InlineSetupCardItem } from './workspaceTypes';

function applyQuoteToSetupPlan(plan: SetupDraftPlan, quotedContext?: string | null): SetupDraftPlan {
  const trimmed = quotedContext?.trim();
  if (!trimmed) return plan;
  const snippet = trimmed.slice(0, 600);
  const contextKeyByKind: Record<string, string> = {
    goal_create: 'objective',
    bot_create: 'systemInstructions',
    schedule_create: 'promptOrCommand',
    task_create: 'title',
  };
  const targetKey = contextKeyByKind[plan.kind];
  if (!targetKey) return plan;
  const nextFields = plan.fields.map((f) => {
    if (f.key !== targetKey) return f;
    const nextVal =
      f.key === 'title'
        ? f.value && f.value !== 'New Task'
          ? f.value
          : snippet.split(/\r?\n/)[0].slice(0, 80)
        : f.value
          ? `${f.value}\n\n${snippet}`
          : snippet;
    return { ...f, value: nextVal };
  });
  const nextPayload = { ...plan.payload };
  const updatedField = nextFields.find((f) => f.key === targetKey);
  if (updatedField) {
    nextPayload[targetKey] = updatedField.value;
  }
  return { ...plan, fields: nextFields, payload: nextPayload };
}

export function useInlineSetupCards(params: {
  onReloadModelsAndPalettes: () => Promise<void>;
  onSessionsMutated?: () => void;
}) {
  const { onReloadModelsAndPalettes, onSessionsMutated } = params;
  const { t, locale } = useI18n();
  const [inlineSetupCards, setInlineSetupCards] = useState<InlineSetupCardItem[]>([]);

  const handleExecuteInlineSetupCard = async (cardId: string) => {
    const target = inlineSetupCards.find((c) => c.id === cardId);
    if (!target || target.executing) return;
    setInlineSetupCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, executing: true, error: null } : c)),
    );
    try {
      const execRes = await executeSetupPlan(target.plan, target.editedValues, locale);
      setInlineSetupCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, executing: false, result: execRes } : c)),
      );
      onSessionsMutated?.();
      await onReloadModelsAndPalettes();
      window.dispatchEvent(new Event('mateone:wallet-updated'));
    } catch (err) {
      setInlineSetupCards((prev) =>
        prev.map((c) =>
          c.id === cardId
            ? {
                ...c,
                executing: false,
                error: err instanceof Error ? err.message : t('concierge.execFailed'),
              }
            : c,
        ),
      );
    }
  };

  const tryStartConversationalSetup = async (
    displayPrompt: string,
    quotedContext?: string | null,
  ): Promise<boolean> => {
    if (!isConversationalSetupPrompt(displayPrompt)) return false;
    const rawPlan = parseSetupIntent(displayPrompt, 'all', undefined, locale);
    const parsedPlan = applyQuoteToSetupPlan(rawPlan, quotedContext);
    const cardId = parsedPlan.id;
    setInlineSetupCards((prev) => [
      ...prev,
      {
        id: cardId,
        userPrompt: displayPrompt,
        plan: parsedPlan,
        editedValues: {},
        executing: Boolean(parsedPlan.autoExecutable),
        result: null,
        error: null,
      },
    ]);
    if (parsedPlan.autoExecutable) {
      try {
        const execRes = await executeSetupPlan(parsedPlan, {}, locale);
        setInlineSetupCards((prev) =>
          prev.map((c) => (c.id === cardId ? { ...c, executing: false, result: execRes } : c)),
        );
        await onReloadModelsAndPalettes();
      } catch (err) {
        setInlineSetupCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  executing: false,
                  error: err instanceof Error ? err.message : t('concierge.execFailed'),
                }
              : c,
          ),
        );
      }
    }
    return true;
  };

  return {
    inlineSetupCards,
    setInlineSetupCards,
    handleExecuteInlineSetupCard,
    tryStartConversationalSetup,
  };
}
