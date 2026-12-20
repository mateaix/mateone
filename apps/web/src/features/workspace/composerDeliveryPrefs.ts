export type SendKeyMode = 'enter' | 'mod-enter';
export type StreamingFollowUpMode = 'queue' | 'steer';

export interface ComposerDeliveryPrefs {
  sendKeyMode: SendKeyMode;
  streamingFollowUpMode: StreamingFollowUpMode;
}

export const DELIVERY_PREFS_STORAGE_KEY = 'mateone.composer.deliveryPrefs.v1';
export const DELIVERY_PREFS_UPDATED_EVENT = 'mateone:delivery-prefs-updated';
export const COMPOSER_STEER_EVENT = 'mateone:composer-steer-now';

export const DEFAULT_DELIVERY_PREFS: ComposerDeliveryPrefs = {
  sendKeyMode: 'enter',
  streamingFollowUpMode: 'queue',
};

export function readComposerDeliveryPrefs(): ComposerDeliveryPrefs {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_DELIVERY_PREFS };
  try {
    const raw = localStorage.getItem(DELIVERY_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DELIVERY_PREFS };
    const parsed = JSON.parse(raw) as Partial<ComposerDeliveryPrefs>;
    return {
      sendKeyMode: parsed.sendKeyMode === 'mod-enter' ? 'mod-enter' : 'enter',
      streamingFollowUpMode: parsed.streamingFollowUpMode === 'steer' ? 'steer' : 'queue',
    };
  } catch {
    return { ...DEFAULT_DELIVERY_PREFS };
  }
}

export function saveComposerDeliveryPrefs(
  patch: Partial<ComposerDeliveryPrefs>,
): ComposerDeliveryPrefs {
  const current = readComposerDeliveryPrefs();
  const next: ComposerDeliveryPrefs = {
    sendKeyMode: patch.sendKeyMode ?? current.sendKeyMode,
    streamingFollowUpMode: patch.streamingFollowUpMode ?? current.streamingFollowUpMode,
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(DELIVERY_PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DELIVERY_PREFS_UPDATED_EVENT, { detail: next }));
  }
  return next;
}

export type ComposerEnterAction = 'none' | 'send' | 'queue' | 'steer';

export interface EnterKeyContext {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  isComposing?: boolean;
  streaming: boolean;
  hasPayload: boolean;
  prefs: ComposerDeliveryPrefs;
}

export function resolveComposerEnterAction(ctx: EnterKeyContext): ComposerEnterAction {
  if (ctx.key !== 'Enter' || ctx.shiftKey || ctx.isComposing) return 'none';
  if (!ctx.hasPayload) return 'none';

  const hasMod = ctx.metaKey || ctx.ctrlKey;
  const altFollowUp: StreamingFollowUpMode =
    ctx.prefs.streamingFollowUpMode === 'steer' ? 'queue' : 'steer';

  if (ctx.streaming) {
    if (ctx.prefs.sendKeyMode === 'mod-enter') {
      return hasMod ? ctx.prefs.streamingFollowUpMode : 'none';
    }
    return hasMod ? altFollowUp : ctx.prefs.streamingFollowUpMode;
  }

  if (ctx.prefs.sendKeyMode === 'mod-enter') {
    return hasMod ? 'send' : 'none';
  }
  return 'send';
}
