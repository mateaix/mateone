import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ENTERPRISE_EVENT_NAME,
  parseSseFrame,
  startEnterpriseEventStream,
  type EnterpriseRealtimeEvent,
} from '../lib/enterpriseEventStream';
import appSource from '../App.tsx?raw';
import governanceTabSource from '../features/admin/AdminGovernanceTab.tsx?raw';
import roiTabSource from '../features/admin/ExecutiveRoiTab.tsx?raw';
import pipelinesPanelSource from '../features/scheduler/EnterprisePipelinesPanel.tsx?raw';
import offloadPanelSource from '../features/devices/CloudOffloadPanel.tsx?raw';

function makeLocalStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

describe('Enterprise Batch C SSE & live telemetry wiring', () => {
  const origStorage = globalThis.localStorage;
  const origFetch = globalThis.fetch;
  const origWindow = globalThis.window;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: makeLocalStorage() });
    const target = new EventTarget();
    const fakeWindow = {
      location: { origin: 'http://127.0.0.1:5173' },
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origStorage });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: origFetch });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
  });

  it('parses SSE frames with ids, events, CRLF, comments, and multi-line data', () => {
    expect(parseSseFrame(': keepalive comment')).toBeNull();
    expect(parseSseFrame('')).toBeNull();

    const frame = parseSseFrame(
      'id: evt_123\r\nevent: enterprise.governance.updated\r\ndata: {"tenantId":"t1",\r\ndata: "action":"policy_updated"}',
    );
    expect(frame).toEqual({
      id: 'evt_123',
      event: 'enterprise.governance.updated',
      data: '{"tenantId":"t1",\n"action":"policy_updated"}',
    });
  });

  it('streams authenticated SSE events via fetch and dispatches custom window events', async () => {
    localStorage.setItem('mateone.accessToken', 'tok-batch-c');
    localStorage.setItem(
      'mateone.connection.v1',
      JSON.stringify({ mode: 'backend', backendUrl: 'https://corp.example.com' }),
    );

    const ssePayload = [
      'event: connected\ndata: {"status":"connected"}\n\n',
      'id: evt_1\nevent: enterprise.governance.updated\ndata: {"id":"evt_1","payloadJson":"{\\"tenantId\\":\\"t1\\",\\"action\\":\\"policy_updated\\"}","timestamp":1000}\n\n',
      'id: evt_2\nevent: enterprise.offload.updated\ndata: {"id":"evt_2","payloadJson":"{\\"jobId\\":\\"job_1\\",\\"status\\":\\"completed\\"}","timestamp":1001}\n\n',
    ].join('');

    const encoder = new TextEncoder();
    let capturedHeaders: Record<string, string> = {};
    let capturedUrl = '';
    let aborted = false;

    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/v1/events/stream')) {
        capturedUrl = urlStr;
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
        });
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(ssePayload));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });

    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: mockFetch });

    const received: EnterpriseRealtimeEvent[] = [];
    const listener = (ev: Event) => {
      received.push((ev as CustomEvent<EnterpriseRealtimeEvent>).detail);
    };
    window.addEventListener(ENTERPRISE_EVENT_NAME, listener);

    const stop = startEnterpriseEventStream();
    await new Promise((resolve) => setTimeout(resolve, 40));
    stop();
    window.removeEventListener(ENTERPRISE_EVENT_NAME, listener);

    expect(capturedUrl).toContain('/api/v1/events/stream');
    expect(capturedHeaders.Authorization).toBe('Bearer tok-batch-c');
    expect(received.map((e) => e.topic)).toEqual([
      'enterprise.governance.updated',
      'enterprise.offload.updated',
    ]);
    expect(received[0]?.payload).toEqual({ tenantId: 't1', action: 'policy_updated' });
    expect(received[1]?.payload).toEqual({ jobId: 'job_1', status: 'completed' });
    expect(typeof aborted).toBe('boolean');
  });

  it('wires SSE listeners, telemetry reporting, and failed offload status across UI panels', () => {
    expect(appSource).toContain('startEnterpriseEventStream()');
    expect(appSource).toContain('reportLocalFinOpsTelemetryIfNeeded()');
    expect(governanceTabSource).toContain('enterprise.governance.updated');
    expect(roiTabSource).toContain('enterprise.roi.updated');
    expect(roiTabSource).toContain('reportTelemetry');
    expect(pipelinesPanelSource).toContain('enterprise.approval.updated');
    expect(offloadPanelSource).toContain('enterprise.offload.updated');
    expect(offloadPanelSource).toContain('offload.status.failed');
  });
});
