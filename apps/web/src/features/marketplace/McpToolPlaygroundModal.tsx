import { useEffect, useState } from 'react';
import { MessageSquare, Play, Wrench } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiModal, UiSelect, UiTextarea } from '../../components/ui';

export interface PlaygroundMcpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  input_schema?: Record<string, unknown>;
}

function buildDefaultArgsJson(tool: PlaygroundMcpTool | null): string {
  if (!tool) return '{}';
  if (tool.name === 'mateone_echo') {
    return JSON.stringify({ message: 'Hello from MateOne MCP Playground' }, null, 2);
  }
  if (tool.name === 'doc_outline') {
    return JSON.stringify({ markdown: '# Overview\n## Architecture\n## Verification' }, null, 2);
  }
  const schema = tool.inputSchema ?? tool.input_schema;
  const props = schema && typeof schema.properties === 'object' && schema.properties
    ? (schema.properties as Record<string, Record<string, unknown>>)
    : null;
  if (!props) return '{}';
  const sample: Record<string, unknown> = {};
  for (const [k, def] of Object.entries(props)) {
    const typ = typeof def?.type === 'string' ? def.type : 'string';
    if (typ === 'number' || typ === 'integer') sample[k] = 0;
    else if (typ === 'boolean') sample[k] = false;
    else if (typ === 'array') sample[k] = [];
    else if (typ === 'object') sample[k] = {};
    else sample[k] = '';
  }
  return JSON.stringify(sample, null, 2);
}

export function McpToolPlaygroundModal({
  open,
  onClose,
  tools,
  selectedToolName,
  onSelectToolName,
  mcpBaseUrl,
  subtitleOverride,
  onExecuteTool,
  onUseInChat,
}: {
  open: boolean;
  onClose: () => void;
  tools: PlaygroundMcpTool[];
  selectedToolName: string;
  onSelectToolName: (name: string) => void;
  mcpBaseUrl: string;
  subtitleOverride?: string;
  onExecuteTool?: (
    toolName: string,
    args: Record<string, unknown>,
  ) => Promise<{ ok: boolean; status: number; rawText: string }>;
  onUseInChat?: (tool: PlaygroundMcpTool) => void;
}) {
  const { t } = useI18n();
  const activeTool = tools.find((tl) => tl.name === selectedToolName) ?? tools[0] ?? null;
  const [argsText, setArgsText] = useState('{}');
  const [running, setRunning] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [resultText, setResultText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);

  useEffect(() => {
    if (!open || !activeTool) return;
    setArgsText(buildDefaultArgsJson(activeTool));
    setResultText(null);
    setErrorText(null);
    setLatencyMs(null);
    setHttpStatus(null);
  }, [open, activeTool?.name, subtitleOverride]);

  async function handleRun() {
    if (!activeTool) return;
    let parsed: Record<string, unknown>;
    try {
      const val: unknown = argsText.trim() ? JSON.parse(argsText) : {};
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        setErrorText(t('marketplace.mcpInvalidJson'));
        return;
      }
      parsed = val as Record<string, unknown>;
    } catch {
      setErrorText(t('marketplace.mcpInvalidJson'));
      return;
    }

    setRunning(true);
    setErrorText(null);
    setResultText(null);
    setHttpStatus(null);
    const started = performance.now();
    try {
      if (onExecuteTool) {
        const res = await onExecuteTool(activeTool.name, parsed);
        setLatencyMs(Math.round(performance.now() - started));
        setHttpStatus(res.status);
        let formatted = res.rawText;
        try {
          formatted = JSON.stringify(JSON.parse(res.rawText), null, 2);
        } catch {
          // Keep plain text payload if non-JSON
        }
        if (!res.ok) {
          setErrorText(formatted || `HTTP ${res.status}`);
        } else {
          setResultText(formatted);
        }
      } else {
        const base = mcpBaseUrl.replace(/\/+$/, '');
        const res = await fetch(`${base}/v1/tools/call`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: activeTool.name, arguments: parsed }),
          signal: AbortSignal.timeout(10000),
        });
        setLatencyMs(Math.round(performance.now() - started));
        setHttpStatus(res.status);
        const raw = await res.text();
        let formatted = raw;
        try {
          formatted = JSON.stringify(JSON.parse(raw), null, 2);
        } catch {
          // Keep plain text payload if non-JSON
        }
        if (!res.ok) {
          setErrorText(formatted || `HTTP ${res.status}`);
        } else {
          setResultText(formatted);
        }
      }
    } catch (e) {
      setLatencyMs(Math.round(performance.now() - started));
      setErrorText(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setRunning(false);
    }
  }

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('marketplace.mcpPlaygroundTitle')}
      subtitle={subtitleOverride ?? `${mcpBaseUrl.replace(/\/+$/, '')}/v1/tools/call`}
      size="lg"
      footer={
        <>
          {activeTool && onUseInChat && (
            <button
              type="button"
              onClick={() => {
                onUseInChat(activeTool);
                onClose();
              }}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>{t('marketplace.useInChat')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('marketplace.close')}
          </button>
          <button
            type="button"
            data-testid="mcp-playground-run-btn"
            disabled={!activeTool || running}
            onClick={() => void handleRun()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>{running ? t('marketplace.mcpRunning') : t('marketplace.mcpRunTool')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            <Wrench className="h-3.5 w-3.5" />
            <span>Tool</span>
          </div>
          <UiSelect
            variant="field"
            ariaLabel="MCP Tool"
            value={activeTool?.name ?? ''}
            onChange={onSelectToolName}
            options={tools.map((tl) => ({ value: tl.name, label: tl.name }))}
          />
          {activeTool?.description && (
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {activeTool.description}
            </p>
          )}
        </div>

        <label className="block space-y-1.5">
          <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('marketplace.mcpArgsLabel')}
          </span>
          <UiTextarea
            rows={5}
            value={argsText}
            onChange={(e) => setArgsText(e.target.value)}
            className="font-mono text-[11px]"
          />
        </label>

        {(resultText !== null || errorText !== null) && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('marketplace.mcpResultLabel')}
              </span>
              <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {httpStatus ? `HTTP ${httpStatus}` : ''}
                {latencyMs !== null ? ` · ${t('marketplace.mcpLatency', { ms: latencyMs })}` : ''}
              </span>
            </div>
            <pre
              data-testid="mcp-playground-result"
              className="max-h-56 overflow-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed"
              style={{
                backgroundColor: errorText ? 'rgba(239, 68, 68, 0.08)' : 'var(--mo-bg-canvas)',
                borderColor: errorText ? 'rgba(239, 68, 68, 0.35)' : 'var(--mo-border-default)',
                color: errorText ? 'var(--mo-status-error)' : 'var(--mo-fg-primary)',
              }}
            >
              {errorText ?? resultText}
            </pre>
          </div>
        )}
      </div>
    </UiModal>
  );
}
