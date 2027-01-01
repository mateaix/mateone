import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collapseCarriageReturnProgress,
  runOpenAiChatWithLocalMcpTools,
  sanitizeMcpToolOutput,
  ToolsUnsupportedError,
  truncateHeadTailText,
} from '../mcpToolLoop';

function sseResponse(frames: string[]): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const f of frames) {
        controller.enqueue(enc.encode(f));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mcpToolLoop', () => {
  it('strips large dataBase64 payloads while preserving capture metadata', () => {
    const huge = 'A'.repeat(2048);
    const out = sanitizeMcpToolOutput(
      JSON.stringify({
        ok: true,
        captureId: 'cap-123',
        screenshotPath: '/tmp/shot.png',
        dataBase64: huge,
        nested: { imageBase64: huge },
      }),
    );
    const parsed = JSON.parse(out) as Record<string, unknown>;
    expect(parsed.captureId).toBe('cap-123');
    expect(parsed.screenshotPath).toBe('/tmp/shot.png');
    expect(String(parsed.dataBase64)).toContain('base64 image omitted');
    expect(String((parsed.nested as Record<string, unknown>).imageBase64)).toContain(
      'base64 image omitted',
    );
  });

  it('assembles fragmented SSE tool_calls, executes local MCP tool, and streams round-2 reply', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.endsWith('/mcp')) {
        expect(body.method).toBe('tools/call');
        expect((body.params as { name: string }).name).toBe('computer_launch_app');
        expect((body.params as { arguments: { name: string } }).arguments).toEqual({
          name: 'Calculator',
        });
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'text', text: 'Executed computer_launch_app' }],
              structuredContent: { ok: true, name: 'Calculator' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      capturedBodies.push(body);
      if (capturedBodies.length === 1) {
        return sseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"computer_","arguments":"{\\"na"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"launch_app","arguments":"me\\":\\"Calculator\\"}"}}]}}]}\n\n',
          'data: {"usage":{"prompt_tokens":100,"completion_tokens":20}}\n\n',
          'data: [DONE]\n\n',
        ]);
      }

      return sseResponse([
        'data: {"choices":[{"delta":{"content":"已为你打开计算器。"}}]}\n\n',
        'data: {"usage":{"prompt_tokens":150,"completion_tokens":12}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const toolCallsSeen: string[] = [];
    const toolResultsSeen: string[] = [];
    const deltas: string[] = [];

    const result = await runOpenAiChatWithLocalMcpTools({
      endpointUrl: 'https://example.com/v1/chat/completions',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: '打开计算器' }],
      tools: [
        {
          type: 'function',
          function: {
            name: 'computer_launch_app',
            description: 'Launch app',
            parameters: { type: 'object', properties: { name: { type: 'string' } } },
          },
        },
      ],
      systemToolAddendum: 'Use local tools.',
      permissionMode: 'bypassPermissions',
      engine: 'openai-chat',
      onToolCall: (ev) => toolCallsSeen.push(ev.toolName),
      onToolResult: (ev) => toolResultsSeen.push(`${ev.toolName}:${ev.isError}`),
      onDelta: (d) => deltas.push(d),
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(toolCallsSeen).toEqual(['computer_launch_app']);
    expect(toolResultsSeen).toEqual(['computer_launch_app:false']);
    expect(deltas.join('')).toBe('已为你打开计算器。');
    expect(result.content).toBe('已为你打开计算器。');
    expect(result.inputTokens).toBe(250);
    expect(result.outputTokens).toBe(32);
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0].outputPreview).toContain('Calculator');

    // Verify round-2 messages contain assistant tool_calls + role: "tool"
    const round2Msgs = capturedBodies[1].messages as Array<Record<string, unknown>>;
    expect(round2Msgs.some((m) => m.role === 'tool' && m.tool_call_id === 'call_1')).toBe(true);
    expect(round2Msgs[0].role).toBe('system');
  });

  it('throws ToolsUnsupportedError on round-0 HTTP 400 mentioning tools', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{"error":{"message":"tools parameter is not supported"}}', { status: 400 }),
    );

    await expect(
      runOpenAiChatWithLocalMcpTools({
        endpointUrl: 'https://example.com/v1/chat/completions',
        headers: { 'Content-Type': 'application/json' },
        model: 'legacy-model',
        messages: [{ role: 'user', content: 'hi' }],
        tools: [
          {
            type: 'function',
            function: { name: 'browser_open', description: '', parameters: { type: 'object' } },
          },
        ],
        systemToolAddendum: '',
        engine: 'openai-chat',
      }),
    ).rejects.toBeInstanceOf(ToolsUnsupportedError);
  });

  it('folds bare carriage-return progress frames while preserving CRLF newlines', () => {
    const raw = 'start\r\nInstalling 10%\rInstalling 60%\rInstalling 100%\r\n\rdone\n';
    expect(collapseCarriageReturnProgress(raw)).toBe('start\r\nInstalling 100%\r\ndone\n');
    expect(collapseCarriageReturnProgress('a\r\nb\r\n')).toBe('a\r\nb\r\n');
  });

  it('truncates oversized output with 1/3 head + 2/3 tail and preserves UTF-16 surrogate pairs', () => {
    const lines = [
      'HEAD_MARKER: command started 🚀',
      ...Array.from({ length: 40 }, (_, i) => `middle output line ${i} 🚀 padding padding`),
      'TAIL_MARKER: final error stacktrace at index.ts:99',
    ];
    const out = truncateHeadTailText(lines.join('\n'), 500);
    expect(out).toContain('HEAD_MARKER: command started 🚀');
    expect(out).toContain('TAIL_MARKER: final error stacktrace at index.ts:99');
    expect(out).toContain('lines /');
    expect(out).toContain('chars truncated]');
    // Ensure no lone UTF-16 surrogates remain
    for (let i = 0; i < out.length; i += 1) {
      const code = out.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = out.charCodeAt(i + 1);
        expect(next >= 0xdc00 && next <= 0xdfff).toBe(true);
        i += 1;
      } else {
        expect(code >= 0xdc00 && code <= 0xdfff).toBe(false);
      }
    }
  });
});
