import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IN_FLIGHT_TURNS_CHANGED_EVENT,
  buildRecoveryCheckpointPrompt,
  claimTurnForAutoResume,
  dismissAllResumableTurns,
  dismissResumableTurn,
  extractLatestExternalSessionId,
  getResumableSessionIds,
  isInterruptedTurnAutoResumeEnabled,
  isPersistedInterruptedAssistantMessage,
  isTransientStreamDisconnectError,
  listResumableInFlightTurns,
  peekAutoResumeCandidate,
  recordInFlightTurn,
  releaseBootAutoResumeClaim,
  resetBootAutoResumeClaimsForTest,
  setInterruptedTurnAutoResumeEnabled,
  stripRecoveryCheckpointBlock,
  updateInFlightTurnCheckpoint,
  waitForLocalRuntimeHealth,
} from '../features/workspace/inFlightTurnJournal';
import {
  classifyTurnEnd,
  createTurnStopRegistry,
  parseTurnEndRecord,
} from '../features/workspace/turnEndClassifier';
import { parseUsageBadge } from '../features/workspace/workspaceTypes';
import { streamLocalCliTurn, streamLocalModelChat } from '../lib/localRuntime';

const memoryStorage = new Map<string, string>();

function installWindowMock() {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => memoryStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          memoryStorage.set(k, v);
        },
        removeItem: (k: string) => {
          memoryStorage.delete(k);
        },
        clear: () => {
          memoryStorage.clear();
        },
      },
    },
  });
}

function makeSseResponse(chunks: string[], contentType = 'text/event-stream'): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': contentType },
  });
}

describe('restart recovery & stream interruption detection', () => {
  beforeEach(() => {
    installWindowMock();
    memoryStorage.clear();
    resetBootAutoResumeClaimsForTest();
    vi.restoreAllMocks();
  });

  it('detects premature SSE EOF without done event in streamLocalCliTurn as interrupted', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeSseResponse([
        'event: start\ndata: {"type":"start","turn_id":"t1","harness":"codex"}\n\n',
        'event: delta\ndata: {"type":"delta","delta":"Checking repository..."}\n\n',
      ]),
    );

    const summary = await streamLocalCliTurn({
      harnessKind: 'codex',
      cwd: '/repo',
      prompt: 'review this project',
    });
    expect(summary.exitCode).toBe(-1);
    expect(summary.interrupted).toBe(true);
    expect(summary.finalText).toBe('Checking repository...');
  });

  it('marks streamLocalCliTurn as interrupted when done event carries non-zero exit_code', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeSseResponse([
        'event: delta\ndata: {"type":"delta","delta":"Partial reply"}\n\n',
        'event: done\ndata: {"type":"done","turn_id":"t2","harness":"codex","final_text":"Partial reply","external_session_id":"thread_abc","exit_code":130}\n\n',
      ]),
    );

    const summary = await streamLocalCliTurn({
      harnessKind: 'codex',
      cwd: '/repo',
      prompt: 'review',
    });
    expect(summary.exitCode).toBe(130);
    expect(summary.interrupted).toBe(true);
    expect(summary.externalSessionId).toBe('thread_abc');
  });

  it('detects missing terminal frame in streamLocalModelChat', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Half answer"}}]}\n\n',
      ]),
    );
    const partial = await streamLocalModelChat({
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen3',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(partial.interrupted).toBe(true);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Full answer"},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    const complete = await streamLocalModelChat({
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen3',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(complete.interrupted).toBe(false);
  });

  it('resumes persisted interrupted assistant turn with checkpoint prompt and restored thread ID', () => {
    const now = 1_700_000_000_000;
    const msgs = [
      { id: 'u1', role: 'user', contentText: 'Review the repository', createdAt: now - 10_000 },
      {
        id: 'a1',
        role: 'assistant',
        contentText: 'I checked package layout and git status so far.',
        usageJson: JSON.stringify({
          live: true,
          interrupted: true,
          externalSessionId: 'thread_xyz_99',
        }),
        createdAt: now - 5_000,
      },
    ];
    expect(isPersistedInterruptedAssistantMessage(msgs[1])).toBe(true);
    expect(extractLatestExternalSessionId(msgs)).toBe('thread_xyz_99');
    expect(parseUsageBadge(msgs[1].usageJson ?? null)?.interrupted).toBe(true);
    expect(parseUsageBadge(msgs[1].usageJson ?? null)?.externalSessionId).toBe('thread_xyz_99');

    const claim = claimTurnForAutoResume('sess-int', msgs, now);
    expect(claim?.source).toBe('interrupted_assistant');
    expect(claim?.mode).toBe('continue_interrupted');
    expect(claim?.externalSessionId).toBe('thread_xyz_99');
    expect(claim?.attempt).toBe(1);
    expect(claim?.prompt).toContain('[MATEONE_RECOVERY_CHECKPOINT v1]');
    expect(claim?.prompt).toContain('I checked package layout and git status so far.');
    expect(claim?.prompt).toContain('Do not repeat steps that already completed');
    expect(claim?.prompt).toContain('rejected by user');

    // Second boot does not re-claim same interrupted assistant message
    resetBootAutoResumeClaimsForTest();
    expect(claimTurnForAutoResume('sess-int', msgs, now + 1000)).toBeNull();
  });

  it('resumes journal entry marked app_restart even when partial assistant message lacks flag', () => {
    const now = 1_700_000_000_000;
    recordInFlightTurn({
      sessionId: 'sess-restart',
      sessionTitle: 'Audit repo',
      prompt: 'Audit repo',
      modelSelection: 'cli::codex',
      externalSessionId: 'thr_123',
      startedAtMs: now - 15_000,
    });
    updateInFlightTurnCheckpoint(
      'sess-restart',
      {
        interruptedReason: 'app_restart',
        partialProgressSummary: 'Ran 3 tool calls checking tests',
      },
      now - 2_000,
    );
    const msgs = [
      { id: 'u1', role: 'user', contentText: 'Audit repo', createdAt: now - 15_000 },
      { id: 'a1', role: 'assistant', contentText: 'Working on it...', usageJson: '{"live":true}', createdAt: now - 3_000 },
    ];
    const claim = claimTurnForAutoResume('sess-restart', msgs, now);
    expect(claim?.source).toBe('journal');
    expect(claim?.mode).toBe('continue_interrupted');
    expect(claim?.modelSelection).toBe('cli::codex');
    expect(claim?.externalSessionId).toBe('thr_123');
    expect(claim?.prompt).toContain('Ran 3 tool calls checking tests');
  });

  it('still clears journal for normal completed assistant message', () => {
    const now = 1_700_000_000_000;
    recordInFlightTurn({
      sessionId: 'sess-normal',
      prompt: 'Say hi',
      startedAtMs: now - 5_000,
    });
    const msgs = [
      { id: 'u1', role: 'user', contentText: 'Say hi', createdAt: now - 5_000 },
      { id: 'a1', role: 'assistant', contentText: 'Hello!', usageJson: '{"live":true}', createdAt: now - 1_000 },
    ];
    expect(claimTurnForAutoResume('sess-normal', msgs, now)).toBeNull();
    expect(listResumableInFlightTurns(now)).toEqual([]);
  });

  it('respects auto-resume kill switch and dismissResumableTurn', () => {
    const now = 1_700_000_000_000;
    recordInFlightTurn({
      sessionId: 'sess-sw',
      prompt: 'Long task',
      startedAtMs: now - 5_000,
    });
    const msgs = [{ id: 'u1', role: 'user', contentText: 'Long task', createdAt: now - 5_000 }];

    expect(isInterruptedTurnAutoResumeEnabled()).toBe(true);
    setInterruptedTurnAutoResumeEnabled(false);
    expect(isInterruptedTurnAutoResumeEnabled()).toBe(false);
    expect(claimTurnForAutoResume('sess-sw', msgs, now)).toBeNull();

    setInterruptedTurnAutoResumeEnabled(true);
    dismissResumableTurn('sess-sw');
    expect(listResumableInFlightTurns(now)).toEqual([]);
    expect(claimTurnForAutoResume('sess-sw', msgs, now)).toBeNull();
  });

  it('classifies transient stream disconnect errors accurately and bounds checkpoint summary', () => {
    expect(isTransientStreamDisconnectError('Failed to fetch')).toBe(true);
    expect(isTransientStreamDisconnectError('NetworkError when attempting to fetch')).toBe(true);
    expect(isTransientStreamDisconnectError('socket hang up')).toBe(true);
    expect(isTransientStreamDisconnectError('ECONNRESET')).toBe(true);
    expect(isTransientStreamDisconnectError('HTTP 401 Unauthorized')).toBe(false);
    expect(isTransientStreamDisconnectError('Invalid API key')).toBe(false);

    const prompt = buildRecoveryCheckpointPrompt('Original task', {
      attempt: 2,
      partialProgressSummary: 'x'.repeat(1_000),
    });
    expect(prompt).toContain('automatic recovery attempt 2');
    expect(prompt).not.toContain('x'.repeat(481));
    expect(prompt.length).toBeLessThan(1_400);
    expect(stripRecoveryCheckpointBlock(prompt)).toBe('Original task');
  });

  it('isolates turn stop triggers per generation and classifies turn endings accurately', () => {
    const reg = createTurnStopRegistry();
    const g1 = reg.beginTurn('sess-gen');
    reg.noteStop('sess-gen', 'stop_button');
    // Unstarted/withdrawn turn must clear its own stop mark so turn 2 does not inherit it
    reg.withdrawUnstartedTurn('sess-gen', g1);
    const g2 = reg.beginTurn('sess-gen');
    expect(reg.consumeStop('sess-gen', g2)).toBeNull();
    expect(reg.consumeStop('sess-gen', g1)).toBeNull();

    // Stop note on g2 does not leak into g3 either
    reg.noteStop('sess-gen', 'escape');
    const g3 = reg.beginTurn('sess-gen');
    expect(reg.consumeStop('sess-gen', g2)).toBeNull();
    expect(reg.consumeStop('sess-gen', g3)).toBeNull();

    const stopped = classifyTurnEnd({
      completed: false,
      interrupted: true,
      unloading: false,
      stopTrigger: 'escape',
      endedAt: 100,
    });
    expect(stopped).toEqual({ outcome: 'stopped', trigger: 'escape', endedAt: 100 });

    const restart = classifyTurnEnd({
      completed: false,
      interrupted: false,
      unloading: true,
      endedAt: 200,
    });
    expect(restart).toEqual({ outcome: 'interrupted', trigger: 'app_restart', endedAt: 200 });

    const eof = classifyTurnEnd({
      completed: false,
      interrupted: true,
      unloading: false,
      endedAt: 300,
    });
    expect(eof).toEqual({ outcome: 'interrupted', trigger: 'stream_eof', endedAt: 300 });

    const ok = classifyTurnEnd({
      completed: true,
      interrupted: false,
      unloading: false,
      stopTrigger: 'stop_button',
      endedAt: 400,
    });
    expect(ok).toEqual({ outcome: 'completed', endedAt: 400 });
    expect(parseTurnEndRecord(restart)).toEqual(restart);
    expect(parseTurnEndRecord({ outcome: 'bogus' })).toBeUndefined();
  });

  it('enforces context-cleared and awaiting-answer eligibility guards and emits journal events', () => {
    const now = 1_700_000_000_000;
    const target = new EventTarget();
    const prevWin = (globalThis as { window?: unknown }).window;
    const storage = (prevWin as { localStorage: Storage }).localStorage;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: storage,
        dispatchEvent: (ev: Event) => target.dispatchEvent(ev),
      },
    });
    const spy = vi.fn();
    target.addEventListener(IN_FLIGHT_TURNS_CHANGED_EVENT, spy);

    try {
      recordInFlightTurn({ sessionId: 's1', prompt: 'Task 1', startedAtMs: now - 5_000 });
      recordInFlightTurn({ sessionId: 's2', prompt: 'Task 2', startedAtMs: now - 4_000 });
      expect(getResumableSessionIds(now).sort()).toEqual(['s1', 's2']);
      expect(spy).toHaveBeenCalledTimes(2);

      const msgs = [{ id: 'u1', role: 'user', contentText: 'Task 1', createdAt: now - 5_000 }];
      expect(
        peekAutoResumeCandidate('s1', msgs, now, { awaitingUserAnswer: true }),
      ).toBeNull();
      expect(
        claimTurnForAutoResume('s1', msgs, now, { awaitingUserAnswer: true }),
      ).toBeNull();

      // Context reset newer than turn start clears stale journal entry
      expect(
        peekAutoResumeCandidate('s1', msgs, now, { contextClearedAtMs: now - 1_000 }),
      ).toBeNull();
      expect(
        claimTurnForAutoResume('s1', msgs, now, { contextClearedAtMs: now - 1_000 }),
      ).toBeNull();
      expect(getResumableSessionIds(now)).toEqual(['s2']);

      dismissAllResumableTurns();
      expect(getResumableSessionIds(now)).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    }
  });

  it('keeps peekAutoResumeCandidate read-only and supports releaseBootAutoResumeClaim', () => {
    const now = 1_700_000_000_000;
    recordInFlightTurn({
      sessionId: 'sess-peek',
      prompt: 'Resume after daemon ready',
      modelSelection: 'cli::codex',
      startedAtMs: now - 4_000,
    });
    const msgs = [
      { id: 'u1', role: 'user', contentText: 'Resume after daemon ready', createdAt: now - 4_000 },
    ];

    // Repeated peeks must not increment resumeAttempts or block claiming
    expect(peekAutoResumeCandidate('sess-peek', msgs, now)).toEqual({
      modelSelection: 'cli::codex',
      mode: 'replay',
    });
    expect(peekAutoResumeCandidate('sess-peek', msgs, now)).toEqual({
      modelSelection: 'cli::codex',
      mode: 'replay',
    });
    expect(listResumableInFlightTurns(now)[0].resumeAttempts).toBe(0);

    const claim1 = claimTurnForAutoResume('sess-peek', msgs, now);
    expect(claim1?.attempt).toBe(1);
    expect(peekAutoResumeCandidate('sess-peek', msgs, now)).toBeNull();

    // Release claim when cold-boot dispatch failed before daemon started
    releaseBootAutoResumeClaim('sess-peek');
    expect(peekAutoResumeCandidate('sess-peek', msgs, now)).toEqual({
      modelSelection: 'cli::codex',
      mode: 'replay',
    });
    const claim2 = claimTurnForAutoResume('sess-peek', msgs, now + 500);
    expect(claim2?.attempt).toBe(2);
  });

  it('waitForLocalRuntimeHealth retries transient failures until endpoints return 200', async () => {
    let calls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1;
      if (calls < 3) {
        throw new Error('Failed to fetch');
      }
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    });

    const ok = await waitForLocalRuntimeHealth(['http://127.0.0.1:8082/health'], {
      timeoutMs: 1_500,
      intervalMs: 10,
    });
    expect(ok).toBe(true);
    expect(calls).toBeGreaterThanOrEqual(3);
  });
});
