export const DEFAULT_COMPACTION_STORM_LIMIT = 3;
export const MIN_COMPACTION_RECLAIM_RATIO = 0.1;
export const MIN_COMPACTION_PROGRESS_TOKENS = 200;
export const COMPACTION_STORM_REASON = 'compaction_storm';

export interface CompactionStormVerdict {
  isStorm: boolean;
  consecutiveStalled: number;
  reclaimedRatio: number;
  hadProgress: boolean;
  reason?: string;
}

/**
 * Tracks effective progress across consecutive context compactions so a long-running
 * goal circuit-breaks when repeated compactions neither reclaim context nor advance work.
 */
export class CompactionStormTracker {
  private readonly stormLimit: number;
  private seenToolSignatures = new Set<string>();
  private segmentToolSignatures = new Set<string>();
  private segmentOutputTokens = 0;
  private pendingHasNewToolWork = false;
  private pendingOutputTokens = 0;
  private pendingPreWindow: number | null = null;
  private consecutiveStalled = 0;

  constructor(stormLimit = DEFAULT_COMPACTION_STORM_LIMIT) {
    this.stormLimit = Math.max(1, Math.floor(stormLimit));
  }

  recordToolWork(signature: string): void {
    const clean = signature.trim();
    if (!clean) return;
    this.segmentToolSignatures.add(clean.slice(0, 200));
  }

  recordOutputTokens(tokens: number): void {
    if (!Number.isFinite(tokens) || tokens <= 0) return;
    this.segmentOutputTokens += tokens;
  }

  onCompactionStarted(preWindowTokens: number): void {
    if (this.pendingPreWindow === null && Number.isFinite(preWindowTokens) && preWindowTokens > 0) {
      this.pendingPreWindow = preWindowTokens;
    }
    // Preserve progress across consecutive compaction boundaries instead of overwriting.
    let hasNewWork = false;
    for (const sig of this.segmentToolSignatures) {
      if (!this.seenToolSignatures.has(sig)) {
        hasNewWork = true;
        break;
      }
    }
    this.pendingHasNewToolWork = this.pendingHasNewToolWork || hasNewWork;
    this.pendingOutputTokens += this.segmentOutputTokens;
    for (const sig of this.segmentToolSignatures) {
      this.seenToolSignatures.add(sig);
    }
    this.segmentToolSignatures.clear();
    this.segmentOutputTokens = 0;
  }

  onCompactionFinished(postWindowTokens: number): CompactionStormVerdict {
    const pre = this.pendingPreWindow ?? 0;
    const post = Number.isFinite(postWindowTokens) && postWindowTokens > 0 ? postWindowTokens : 0;
    const reclaimedRatio = pre > 0 ? Math.max(0, (pre - post) / pre) : 0;
    const hadProgress =
      this.pendingHasNewToolWork ||
      this.pendingOutputTokens >= MIN_COMPACTION_PROGRESS_TOKENS ||
      reclaimedRatio >= MIN_COMPACTION_RECLAIM_RATIO;

    if (hadProgress) {
      this.consecutiveStalled = 0;
    } else {
      this.consecutiveStalled += 1;
    }

    this.pendingHasNewToolWork = false;
    this.pendingOutputTokens = 0;
    this.pendingPreWindow = null;

    const isStorm = this.consecutiveStalled >= this.stormLimit;
    return {
      isStorm,
      consecutiveStalled: this.consecutiveStalled,
      reclaimedRatio,
      hadProgress,
      ...(isStorm ? { reason: COMPACTION_STORM_REASON } : {}),
    };
  }

  reset(): void {
    this.seenToolSignatures.clear();
    this.segmentToolSignatures.clear();
    this.segmentOutputTokens = 0;
    this.pendingHasNewToolWork = false;
    this.pendingOutputTokens = 0;
    this.pendingPreWindow = null;
    this.consecutiveStalled = 0;
  }
}

const trackersBySession = new Map<string, CompactionStormTracker>();

export function getCompactionStormTracker(sessionId: string): CompactionStormTracker {
  let tracker = trackersBySession.get(sessionId);
  if (!tracker) {
    tracker = new CompactionStormTracker();
    trackersBySession.set(sessionId, tracker);
  }
  return tracker;
}

export function resetCompactionStormTracker(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  trackersBySession.delete(sessionId);
}

export function clearAllCompactionStormTrackers(): void {
  trackersBySession.clear();
}
