import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleLocalScheduleApiRequest,
  type LocalScheduleRecord,
  type LocalScheduleRunRecord,
} from '../lib/localScheduleStore';

function createStorageStub() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

describe('localScheduleStore', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorageStub());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('routes CRUD, trigger, and runs through Rust runtime when reachable', async () => {
    const mockSchedule: LocalScheduleRecord = {
      id: 'lsch_rust_1',
      accountId: 'local',
      name: 'Nightly Check',
      cronExpr: '*/5 * * * *',
      agentKind: 'native',
      executionMode: 'shell',
      workspaceKind: 'local',
      workingDir: '.',
      promptOrCommand: 'echo ok',
      webhookToken: 'wh_123',
      status: 'active',
      nextRunAt: 1_800_000_000_000,
      createdAt: 1_799_999_000_000,
      updatedAt: 1_799_999_000_000,
    };
    const mockRun: LocalScheduleRunRecord = {
      id: 'lrun_rust_1',
      scheduleId: 'lsch_rust_1',
      fireSource: 'manual',
      status: 'succeeded',
      phase: 'completed',
      outputSummary: 'ok',
      startedAt: 1_799_999_100_000,
      finishedAt: 1_799_999_100_050,
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/local-store/schedules') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify([mockSchedule]), { status: 200 });
      }
      if (url.endsWith('/v1/local-store/schedules') && init?.method === 'POST') {
        return new Response(JSON.stringify(mockSchedule), { status: 201 });
      }
      if (url.endsWith('/v1/local-store/schedules/lsch_rust_1/trigger')) {
        return new Response(JSON.stringify(mockRun), { status: 200 });
      }
      if (url.includes('/v1/local-store/schedules/runs?limit=')) {
        return new Response(JSON.stringify([mockRun]), { status: 200 });
      }
      if (url.endsWith('/v1/local-store/schedules/runs/lrun_rust_1') && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      if (url.endsWith('/v1/local-store/schedules/lsch_rust_1/runs')) {
        return new Response(JSON.stringify([mockRun]), { status: 200 });
      }
      if (url.endsWith('/v1/local-store/schedules/lsch_rust_1/status')) {
        return new Response(JSON.stringify({ ...mockSchedule, status: 'paused' }), { status: 200 });
      }
      if (url.includes('/v1/local-store/schedules/lsch_rust_1?keepRuns=') && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const created = await handleLocalScheduleApiRequest('/api/v1/schedules', 'POST', {
      name: 'Nightly Check',
      cronExpr: '*/5 * * * *',
      executionMode: 'shell',
      promptOrCommand: 'echo ok',
    });
    expect(created.handled).toBe(true);
    expect((created.data as LocalScheduleRecord).id).toBe('lsch_rust_1');

    const listed = await handleLocalScheduleApiRequest('/api/v1/schedules', 'GET', {});
    expect((listed.data as LocalScheduleRecord[])).toHaveLength(1);

    const triggered = await handleLocalScheduleApiRequest(
      '/api/v1/schedules/lsch_rust_1/trigger',
      'POST',
      { fireSource: 'manual' },
    );
    expect((triggered.data as LocalScheduleRunRecord).outputSummary).toBe('ok');

    const runs = await handleLocalScheduleApiRequest('/api/v1/schedules/lsch_rust_1/runs', 'GET', {});
    expect((runs.data as LocalScheduleRunRecord[])[0].id).toBe('lrun_rust_1');

    const allRuns = await handleLocalScheduleApiRequest('/api/v1/schedules/runs?limit=50', 'GET', {});
    expect((allRuns.data as LocalScheduleRunRecord[])).toHaveLength(1);

    const delRun = await handleLocalScheduleApiRequest('/api/v1/schedules/runs/lrun_rust_1', 'DELETE', {});
    expect((delRun.data as { deleted: boolean }).deleted).toBe(true);

    const paused = await handleLocalScheduleApiRequest('/api/v1/schedules/lsch_rust_1/status', 'PATCH', {
      status: 'paused',
    });
    expect((paused.data as LocalScheduleRecord).status).toBe('paused');

    const deleted = await handleLocalScheduleApiRequest('/api/v1/schedules/lsch_rust_1?keepRuns=true', 'DELETE', {});
    expect((deleted.data as { deleted: boolean }).deleted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it('preserves run history on keepRuns=true delete and supports deleting single runs offline', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const s1 = (
      await handleLocalScheduleApiRequest('/api/v1/schedules', 'POST', {
        name: 'Keep History Job',
        cronExpr: '0 9 * * *',
        executionMode: 'script',
        promptOrCommand: 'echo hi',
      })
    ).data as LocalScheduleRecord;
    const r1 = (
      await handleLocalScheduleApiRequest(`/api/v1/schedules/${s1.id}/trigger`, 'POST', {})
    ).data as LocalScheduleRunRecord;

    const s2 = (
      await handleLocalScheduleApiRequest('/api/v1/schedules', 'POST', {
        name: 'Purge History Job',
        cronExpr: '0 10 * * *',
        executionMode: 'agent',
        promptOrCommand: 'hi',
      })
    ).data as LocalScheduleRecord;
    const r2 = (
      await handleLocalScheduleApiRequest(`/api/v1/schedules/${s2.id}/trigger`, 'POST', {})
    ).data as LocalScheduleRunRecord;

    // Delete s1 keeping runs (default)
    await handleLocalScheduleApiRequest(`/api/v1/schedules/${s1.id}`, 'DELETE', {});
    const afterKeep = (
      await handleLocalScheduleApiRequest('/api/v1/schedules/runs?limit=100', 'GET', {})
    ).data as LocalScheduleRunRecord[];
    expect(afterKeep.map((r) => r.id)).toContain(r1.id);
    expect(afterKeep.find((r) => r.id === r1.id)?.scheduleName).toBe('Keep History Job');

    // Delete s2 purging runs
    await handleLocalScheduleApiRequest(`/api/v1/schedules/${s2.id}?keepRuns=false`, 'DELETE', {});
    const afterPurge = (
      await handleLocalScheduleApiRequest('/api/v1/schedules/runs?limit=100', 'GET', {})
    ).data as LocalScheduleRunRecord[];
    expect(afterPurge.map((r) => r.id)).toEqual([r1.id]);

    // Delete single run
    await handleLocalScheduleApiRequest(`/api/v1/schedules/runs/${r1.id}`, 'DELETE', {});
    const afterSingle = (
      await handleLocalScheduleApiRequest('/api/v1/schedules/runs?limit=100', 'GET', {})
    ).data as LocalScheduleRunRecord[];
    expect(afterSingle).toEqual([]);
    expect(r2.scheduleName).toBe('Purge History Job');
  });

  it('falls back to browser localStorage when Rust runtime is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const created = await handleLocalScheduleApiRequest('/api/v1/schedules', 'POST', {
      name: 'Offline Fallback Job',
      cronExpr: '0 9 * * 1-5',
      agentKind: 'codex',
      promptOrCommand: 'Summarize status',
    });
    const sched = created.data as LocalScheduleRecord;
    expect(sched.name).toBe('Offline Fallback Job');

    const run = await handleLocalScheduleApiRequest(`/api/v1/schedules/${sched.id}/trigger`, 'POST', {});
    expect((run.data as LocalScheduleRunRecord).status).toBe('succeeded');

    const runs = await handleLocalScheduleApiRequest(`/api/v1/schedules/${sched.id}/runs`, 'GET', {});
    expect((runs.data as LocalScheduleRunRecord[])).toHaveLength(1);

    const caps = await handleLocalScheduleApiRequest(
      `/api/v1/schedules/${sched.id}/validate-capabilities`,
      'POST',
      { capabilities: ['github.read', 'shell.root'] },
    );
    expect(caps.data).toMatchObject({
      allowed: false,
      granted: ['github.read'],
      denied: ['shell.root'],
    });
  });

  it('aborts running runs and persists new P0 fields offline', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const created = (
      await handleLocalScheduleApiRequest('/api/v1/schedules', 'POST', {
        name: 'P0 Schedule',
        cronExpr: '0 9 * * *',
        agentKind: 'codex',
        executionMode: 'agent',
        promptOrCommand: 'Check status',
        model: 'gpt-5-mini',
        credentialMode: 'bridge',
        permissionMode: 'acceptEdits',
        persistentSession: true,
        silentWhenIdle: true,
        useWorktree: true,
        preRunHook: 'test -d .git',
      })
    ).data as LocalScheduleRecord;

    expect(created.model).toBe('gpt-5-mini');
    expect(created.credentialMode).toBe('bridge');
    expect(created.permissionMode).toBe('acceptEdits');
    expect(created.persistentSession).toBe(true);
    expect(created.silentWhenIdle).toBe(true);
    expect(created.useWorktree).toBe(true);
    expect(created.preRunHook).toBe('test -d .git');

    const run = (
      await handleLocalScheduleApiRequest(`/api/v1/schedules/${created.id}/trigger`, 'POST', {})
    ).data as LocalScheduleRunRecord;

    const aborted = (
      await handleLocalScheduleApiRequest(`/api/v1/schedules/runs/${run.id}/abort`, 'POST', {})
    ).data as { aborted: boolean; runId: string };
    expect(aborted).toEqual({ aborted: true, runId: run.id });

    const runs = (
      await handleLocalScheduleApiRequest(`/api/v1/schedules/${created.id}/runs`, 'GET', {})
    ).data as LocalScheduleRunRecord[];
    expect(runs[0].status).toBe('aborted');
  });

  it('forwards ?keepRuns=false query string through handleLocalOfflineApiRequest and resolves local webhook URL', async () => {
    const { handleLocalOfflineApiRequest } = await import('../lib/localWorkspaceStore');
    const { resolvePublicWebhookUrl } = await import('../lib/enterpriseSync');
    const seenUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        seenUrls.push(String(url));
        return new Response(JSON.stringify({ deleted: true, keepRuns: false }), { status: 200 });
      }),
    );

    await handleLocalOfflineApiRequest('/api/v1/schedules/lsch_q1?keepRuns=false', {
      method: 'DELETE',
    });
    expect(seenUrls.some((u) => u.includes('/v1/local-store/schedules/lsch_q1?keepRuns=false'))).toBe(true);

    localStorage.setItem('mateone.connection.v1', JSON.stringify({ mode: 'local' }));
    const webhookUrl = resolvePublicWebhookUrl('wh_demo123');
    expect(webhookUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v1\/webhooks\/wh_demo123$/);
  });
});
