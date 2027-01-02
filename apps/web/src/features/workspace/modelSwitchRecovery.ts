import { shouldSuppressRedundantRejectionBanner } from './WorkspaceErrorBanner';

export type ModelSwitchRecoveryAction =
  | 'retry_failed_turn'
  | 'resume_held_queue'
  | 'none';

const PRE_DISPATCH_STOP_RE = /stopped before dispatch|已停止发送|停止发送/i;

export function shouldAutoRetryOnModelSwitch(input: {
  previousSelection: string;
  nextSelection: string;
  streaming: boolean;
  errorText: string | null | undefined;
  hasHeldQueue: boolean;
  lastUserPrompt: string | null | undefined;
  isCompareMode: boolean;
  stoppedBeforeDispatchNotice?: string;
}): ModelSwitchRecoveryAction {
  if (
    input.isCompareMode ||
    input.streaming ||
    !input.nextSelection ||
    input.nextSelection === 'none' ||
    input.previousSelection === input.nextSelection
  ) {
    return 'none';
  }

  const cleanErr = input.errorText?.trim() ?? '';
  const isStoppedBeforeDispatch =
    Boolean(cleanErr) &&
    ((input.stoppedBeforeDispatchNotice &&
      cleanErr.includes(input.stoppedBeforeDispatchNotice)) ||
      PRE_DISPATCH_STOP_RE.test(cleanErr));
  const isUserRejectionOrStop =
    Boolean(cleanErr) &&
    (isStoppedBeforeDispatch || shouldSuppressRedundantRejectionBanner(cleanErr));

  if (isUserRejectionOrStop && !input.hasHeldQueue) {
    return 'none';
  }

  if (input.hasHeldQueue) {
    return 'resume_held_queue';
  }

  if (cleanErr && input.lastUserPrompt?.trim()) {
    return 'retry_failed_turn';
  }

  return 'none';
}
