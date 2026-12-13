import { useState } from 'react';
import {
  executeSetupPlan,
  isConversationalSetupPrompt,
  parseSetupIntent,
} from '../../lib/setupConcierge';
import type { InlineSetupCardItem } from './workspaceTypes';

export function useInlineSetupCards(params: {
  onReloadModelsAndPalettes: () => Promise<void>;
  onSessionsMutated?: () => void;
}) {
  const { onReloadModelsAndPalettes, onSessionsMutated } = params;
  const [inlineSetupCards, setInlineSetupCards] = useState<InlineSetupCardItem[]>([]);

  const handleExecuteInlineSetupCard = async (cardId: string) => {
    const target = inlineSetupCards.find((c) => c.id === cardId);
    if (!target || target.executing) return;
    setInlineSetupCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, executing: true, error: null } : c)),
    );
    try {
      const execRes = await executeSetupPlan(target.plan, target.editedValues);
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
                error: err instanceof Error ? err.message : 'Execution failed',
              }
            : c,
        ),
      );
    }
  };

  const tryStartConversationalSetup = async (displayPrompt: string): Promise<boolean> => {
    if (!isConversationalSetupPrompt(displayPrompt)) return false;
    const parsedPlan = parseSetupIntent(displayPrompt, 'all');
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
        const execRes = await executeSetupPlan(parsedPlan, {});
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
                  error: err instanceof Error ? err.message : 'Execution failed',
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
