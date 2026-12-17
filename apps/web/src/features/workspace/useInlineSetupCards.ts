import { useState } from 'react';
import { useI18n } from '../../i18n';
import {
  executeSetupPlan,
  isConversationalSetupPrompt,
  parseSetupIntent,
} from '../../lib/setupConcierge';
import type { SetupDraftPlan } from '../../lib/setupConcierge';
import type { InlineSetupCardItem } from './workspaceTypes';

export function extractLeadingBlockquoteAndCommand(raw: string): {
  commandText: string;
  inlineQuote: string | null;
} {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  let i = 0;
  const quoteLines: string[] = [];
  let sawQuote = false;
  while (i < lines.length) {
    const line = lines[i];
    if (/^ {0,3}>/.test(line)) {
      sawQuote = true;
      quoteLines.push(line.replace(/^ {0,3}>\s?/, ''));
      i += 1;
      continue;
    }
    if (sawQuote && line.trim() === '') {
      i += 1;
      continue;
    }
    break;
  }
  if (!sawQuote || i >= lines.length) {
    return { commandText: normalized.trim(), inlineQuote: null };
  }
  const restLines = lines.slice(i);
  const firstCmdLine = restLines[0] ?? '';
  // Reject >= 4 spaces indentation so indented Markdown code blocks stay literal text
  if (/^ {4,}|\t/.test(firstCmdLine)) {
    return { commandText: normalized.trim(), inlineQuote: null };
  }
  const restTrimmed = restLines.join('\n').trim();
  if (!restTrimmed.startsWith('/')) {
    return { commandText: normalized.trim(), inlineQuote: null };
  }
  const cleanedQuote = quoteLines.join('\n').trim();
  return {
    commandText: restTrimmed,
    inlineQuote: cleanedQuote || null,
  };
}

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
  let titleWasAlreadyCustom = false;
  const nextFields = plan.fields.map((f) => {
    if (f.key !== targetKey) return f;
    let nextVal: string;
    if (f.key === 'title') {
      if (f.value && f.value !== 'New Task') {
        titleWasAlreadyCustom = true;
        nextVal = f.value;
      } else {
        nextVal = snippet.split(/\r?\n/)[0].slice(0, 80);
      }
    } else {
      nextVal = f.value ? `${f.value}\n\n${snippet}` : snippet;
    }
    return { ...f, value: nextVal };
  });
  const nextPayload = { ...plan.payload };
  const updatedField = nextFields.find((f) => f.key === targetKey);
  if (updatedField) {
    nextPayload[targetKey] = updatedField.value;
  }
  const singleLineQuote = snippet.replace(/\s+/g, ' ').slice(0, 96);
  const nextSummary =
    titleWasAlreadyCustom && singleLineQuote
      ? `${plan.summary} · ${singleLineQuote}`
      : plan.summary;
  return { ...plan, summary: nextSummary, fields: nextFields, payload: nextPayload };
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
    const { commandText, inlineQuote } = extractLeadingBlockquoteAndCommand(displayPrompt);
    if (!isConversationalSetupPrompt(commandText)) return false;
    const effectiveQuote =
      [quotedContext?.trim(), inlineQuote?.trim()].filter(Boolean).join('\n\n') || null;
    const connectInput =
      /^\/connect\b/i.test(commandText) &&
      effectiveQuote &&
      !/https?:\/\/|sk-|cli_[a-zA-Z0-9]/i.test(commandText)
        ? `${commandText}\n${effectiveQuote}`
        : commandText;
    const rawPlan = parseSetupIntent(connectInput, 'all', undefined, locale);
    const parsedPlan = applyQuoteToSetupPlan(rawPlan, effectiveQuote);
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
