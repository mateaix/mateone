export type GoalInterventionSource =
  | 'user_message'
  | 'queue_dispatch'
  | 'steer'
  | 'subagent_reply'
  | 'external_event';

export interface GoalInterventionEvent {
  sessionId: string;
  source: GoalInterventionSource;
  at: number;
}

type InterventionListener = (ev: GoalInterventionEvent) => void;

const listeners = new Set<InterventionListener>();

/**
 * Broadcast that a session accepted new input so any goal parked in `active + waiting`
 * wakes immediately instead of sitting idle for the 30-minute safety-net timer.
 */
export function publishGoalSessionIntervention(
  sessionId: string | null | undefined,
  source: GoalInterventionSource,
): void {
  const cleanId = sessionId?.trim();
  if (!cleanId) return;
  const ev: GoalInterventionEvent = {
    sessionId: cleanId,
    source,
    at: Date.now(),
  };
  for (const listener of listeners) {
    listener(ev);
  }
}

export function subscribeGoalSessionIntervention(
  listener: InterventionListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearGoalInterventionListeners(): void {
  listeners.clear();
}
