export type TurnEndOutcome = 'completed' | 'stopped' | 'interrupted' | 'error';

export type TurnStopTrigger =
  | 'stop_button'
  | 'escape'
  | 'steer'
  | 'app_restart'
  | 'stream_eof'
  | 'error';

export interface TurnEndRecord {
  outcome: TurnEndOutcome;
  trigger?: TurnStopTrigger;
  endedAt: number;
  errorCode?: string;
}

const VALID_OUTCOMES = new Set<TurnEndOutcome>(['completed', 'stopped', 'interrupted', 'error']);
const VALID_TRIGGERS = new Set<TurnStopTrigger>([
  'stop_button',
  'escape',
  'steer',
  'app_restart',
  'stream_eof',
  'error',
]);

export function classifyTurnEnd(input: {
  completed: boolean;
  interrupted: boolean;
  unloading: boolean;
  stopTrigger?: TurnStopTrigger | null;
  errorMessage?: string | null;
  endedAt?: number;
}): TurnEndRecord {
  const endedAt = input.endedAt ?? Date.now();
  if (input.stopTrigger && !input.completed) {
    return {
      outcome: 'stopped',
      trigger: input.stopTrigger,
      endedAt,
    };
  }
  if (input.unloading) {
    return {
      outcome: 'interrupted',
      trigger: 'app_restart',
      endedAt,
    };
  }
  if (input.interrupted) {
    return {
      outcome: 'interrupted',
      trigger: 'stream_eof',
      endedAt,
    };
  }
  if (input.errorMessage && !input.completed) {
    return {
      outcome: 'error',
      trigger: 'error',
      endedAt,
      errorCode: input.errorMessage.trim().slice(0, 120) || undefined,
    };
  }
  return {
    outcome: 'completed',
    endedAt,
  };
}

export function parseTurnEndRecord(raw: unknown): TurnEndRecord | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const outcome = typeof obj.outcome === 'string' ? (obj.outcome as TurnEndOutcome) : undefined;
  if (!outcome || !VALID_OUTCOMES.has(outcome)) return undefined;
  const endedAt = typeof obj.endedAt === 'number' && Number.isFinite(obj.endedAt) ? obj.endedAt : 0;
  const rawTrigger = typeof obj.trigger === 'string' ? (obj.trigger as TurnStopTrigger) : undefined;
  const trigger = rawTrigger && VALID_TRIGGERS.has(rawTrigger) ? rawTrigger : undefined;
  const errorCode =
    typeof obj.errorCode === 'string' && obj.errorCode.trim()
      ? obj.errorCode.trim().slice(0, 120)
      : undefined;
  return {
    outcome,
    ...(trigger ? { trigger } : {}),
    endedAt,
    ...(errorCode ? { errorCode } : {}),
  };
}

export interface TurnStopRegistry {
  beginTurn: (sessionId: string) => number;
  noteStop: (sessionId: string, trigger: TurnStopTrigger) => void;
  withdrawUnstartedTurn: (sessionId: string, generation: number) => void;
  forgetWithdrawnStop: (sessionId: string, generation: number) => void;
  hasPendingStop: (sessionId: string) => boolean;
  consumeStop: (sessionId: string, generation: number) => TurnStopTrigger | null;
}

export function createTurnStopRegistry(): TurnStopRegistry {
  const generations = new Map<string, number>();
  const pendingStops = new Map<string, { generation: number; trigger: TurnStopTrigger }>();

  const clearWithdrawn = (sessionId: string, generation: number): void => {
    const note = pendingStops.get(sessionId);
    if (note && note.generation === generation) {
      pendingStops.delete(sessionId);
    }
    if (generations.get(sessionId) === generation) {
      if (generation <= 1) {
        generations.delete(sessionId);
      } else {
        generations.set(sessionId, generation - 1);
      }
    }
  };

  return {
    beginTurn(sessionId: string): number {
      const next = (generations.get(sessionId) ?? 0) + 1;
      generations.set(sessionId, next);
      // Clear any stale stop note left behind by a previous or withdrawn turn.
      pendingStops.delete(sessionId);
      return next;
    },
    noteStop(sessionId: string, trigger: TurnStopTrigger): void {
      const currentGen = generations.get(sessionId);
      if (currentGen === undefined) return;
      pendingStops.set(sessionId, { generation: currentGen, trigger });
    },
    withdrawUnstartedTurn(sessionId: string, generation: number): void {
      clearWithdrawn(sessionId, generation);
    },
    forgetWithdrawnStop(sessionId: string, generation: number): void {
      clearWithdrawn(sessionId, generation);
    },
    hasPendingStop(sessionId: string): boolean {
      return pendingStops.has(sessionId);
    },
    consumeStop(sessionId: string, generation: number): TurnStopTrigger | null {
      const note = pendingStops.get(sessionId);
      if (!note || note.generation !== generation) return null;
      pendingStops.delete(sessionId);
      return note.trigger;
    },
  };
}
