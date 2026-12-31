import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  ShieldAlert,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { UiButton, UiInput, UiModal, UiSelect } from '../../components/ui';
import { useI18n } from '../../i18n';
import {
  approveWorkflowRun,
  buildWorkflowHandoffPrompt,
  deleteWorkflow,
  dispatchWorkflowHandoffToChat,
  listWorkflows,
  runWorkflow,
  saveWorkflow,
  type WorkflowDef,
  type WorkflowRunRecord,
  type WorkflowStep,
  type WorkflowStepAction,
} from './workflowApi';

type DraftStepKind = 'shell' | 'mcp' | 'assert' | 'approval' | 'agentPrompt';

interface DraftStep {
  id: string;
  name: string;
  kind: DraftStepKind;
  value: string;
  capture: string;
}

export interface WorkflowRunnerModalProps {
  open: boolean;
  onClose: () => void;
  workspaceRoot?: string;
  appId?: string;
  pluginId?: string;
  initialWorkflowId?: string;
  initialQuery?: string;
  initialMode?: 'run' | 'create';
  defaultMcpTool?: string;
  onHandoffToChat?: (prompt: string) => void;
}

function sourceLabel(source: WorkflowDef['source']): string {
  if (source === 'workspace') return '.mateone';
  if (source === 'user') return 'Custom';
  return 'Built-in';
}

function stepKindLabel(kind: string): string {
  if (kind === 'shell') return 'Shell';
  if (kind === 'mcp') return 'MCP';
  if (kind === 'assert') return 'Assert';
  if (kind === 'approval') return 'Gate';
  if (kind === 'sleep') return 'Sleep';
  if (kind === 'agentPrompt') return 'AI';
  return kind;
}

export function WorkflowRunnerModal({
  open,
  onClose,
  workspaceRoot = '.',
  appId,
  pluginId,
  initialWorkflowId,
  initialQuery,
  initialMode = 'run',
  defaultMcpTool,
  onHandoffToChat,
}: WorkflowRunnerModalProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [mode, setMode] = useState<'run' | 'create'>(initialMode);
  const [workflows, setWorkflows] = useState<WorkflowDef[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('');
  const [inputs, setInputs] = useState<Record<string, unknown>>({});
  const [dryRun, setDryRun] = useState(false);
  const [running, setRunning] = useState(false);
  const [activeRun, setActiveRun] = useState<WorkflowRunRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quick creator state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [saveToWorkspace, setSaveToWorkspace] = useState(true);
  const [draftSteps, setDraftSteps] = useState<DraftStep[]>([]);
  const [saving, setSaving] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listWorkflows({ workspaceRoot, appId, pluginId });
      setWorkflows(list);
      setSelectedId((cur) => {
        if (initialWorkflowId && list.some((w) => w.id === initialWorkflowId)) {
          return initialWorkflowId;
        }
        if (initialQuery) {
          const q = initialQuery.toLowerCase();
          const hit = list.find(
            (w) => w.id.toLowerCase().includes(q) || w.name.toLowerCase().includes(q),
          );
          if (hit) return hit.id;
        }
        if (cur && list.some((w) => w.id === cur)) return cur;
        return list[0]?.id ?? '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('wfRunner.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [workspaceRoot, appId, pluginId, initialWorkflowId, initialQuery, t]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setActiveRun(null);
    setError(null);
    setDraftSteps([
      defaultMcpTool
        ? {
            id: 'step_1',
            name: `Call ${defaultMcpTool}`,
            kind: 'mcp',
            value: defaultMcpTool,
            capture: 'result',
          }
        : {
            id: 'step_1',
            name: isZh ? '执行检查命令' : 'Run check',
            kind: 'shell',
            value: 'git status --short',
            capture: 'out',
          },
    ]);
    void loadList();
  }, [open, initialMode, defaultMcpTool, isZh, loadList]);

  const selectedWf = useMemo(
    () => workflows.find((w) => w.id === selectedId) ?? null,
    [workflows, selectedId],
  );

  useEffect(() => {
    if (!selectedWf) {
      setInputs({});
      return;
    }
    const defaults: Record<string, unknown> = {};
    for (const spec of selectedWf.inputs) {
      if (spec.default !== undefined && spec.default !== null) {
        defaults[spec.name] = spec.default;
      } else if (spec.type === 'boolean') {
        defaults[spec.name] = false;
      } else if (spec.type === 'enum' && spec.options?.length) {
        defaults[spec.name] = spec.options[0];
      } else {
        defaults[spec.name] = '';
      }
    }
    setInputs(defaults);
    setActiveRun(null);
    setError(null);
  }, [selectedWf?.id]);

  const handleRun = async () => {
    if (!selectedWf || running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await runWorkflow(selectedWf.id, { workspaceRoot, inputs, dryRun });
      setActiveRun(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('wfRunner.runFailed'));
    } finally {
      setRunning(false);
    }
  };

  const handleApprove = async (approved: boolean) => {
    if (!activeRun || running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await approveWorkflowRun(activeRun.id, approved);
      setActiveRun(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('wfRunner.runFailed'));
    } finally {
      setRunning(false);
    }
  };

  const handleHandoff = () => {
    if (!selectedWf || !activeRun) return;
    const prompt = buildWorkflowHandoffPrompt(selectedWf, activeRun, isZh);
    onClose();
    if (onHandoffToChat) {
      onHandoffToChat(prompt);
    } else {
      dispatchWorkflowHandoffToChat(prompt);
    }
  };

  const handleCreate = async () => {
    if (saving || !newName.trim() || draftSteps.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const steps: WorkflowStep[] = draftSteps.map((s, idx) => {
        let action: WorkflowStepAction;
        if (s.kind === 'mcp') {
          action = { kind: 'mcp', tool: s.value.trim(), args: {} };
        } else if (s.kind === 'assert') {
          action = { kind: 'assert', var: s.capture.trim() || 'out', contains: s.value.trim() };
        } else if (s.kind === 'approval') {
          action = { kind: 'approval', message: s.value.trim() || s.name.trim(), previewVar: s.capture.trim() || null };
        } else if (s.kind === 'agentPrompt') {
          action = { kind: 'agentPrompt', prompt: s.value.trim() };
        } else {
          action = { kind: 'shell', command: s.value.trim() };
        }
        return {
          id: `step_${idx + 1}`,
          name: s.name.trim() || `Step ${idx + 1}`,
          description: '',
          onError: 'abort',
          capture: s.capture.trim() || null,
          action,
        };
      });
      const slug =
        newName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || `wf-${Date.now().toString(36)}`;
      const saved = await saveWorkflow({
        workflow: {
          id: slug,
          name: newName.trim(),
          description: newDesc.trim(),
          source: saveToWorkspace ? 'workspace' : 'user',
          appIds: appId ? [appId] : ['full-stack-dev'],
          pluginIds: pluginId ? [pluginId] : [],
          inputs: [],
          steps,
        },
        saveToWorkspace,
        workspaceRoot,
      });
      setNewName('');
      setNewDesc('');
      await loadList();
      setSelectedId(saved.id);
      setMode('run');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('wfRunner.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (wf: WorkflowDef) => {
    if (wf.source === 'builtin') return;
    try {
      await deleteWorkflow(wf.id, workspaceRoot);
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('wfRunner.loadFailed'));
    }
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('wfRunner.title')}
      subtitle={
        appId || pluginId
          ? `${appId ?? pluginId} · ${workspaceRoot || '.'}`
          : workspaceRoot || '.'
      }
      size="xl"
    >
      <div data-testid="workflow-runner-modal" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <UiButton
              size="sm"
              variant={mode === 'run' ? 'primary' : 'secondary'}
              onClick={() => setMode('run')}
            >
              <Play className="h-3.5 w-3.5" />
              <span>{t('wfRunner.tabRun')}</span>
            </UiButton>
            <UiButton
              size="sm"
              variant={mode === 'create' ? 'primary' : 'secondary'}
              onClick={() => setMode('create')}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('wfRunner.tabCreate')}</span>
            </UiButton>
          </div>
          {mode === 'run' && selectedWf && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
              />
              <span>{t('wfRunner.dryRun')}</span>
            </label>
          )}
        </div>

        {error && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-500">
            <span className="min-w-0 flex-1 break-words">{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {mode === 'run' ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
            <div className="space-y-1.5">
              {loading ? (
                <div className="flex items-center gap-2 p-3 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t('common.loading')}</span>
                </div>
              ) : workflows.length === 0 ? (
                <div className="rounded-xl border border-dashed p-3 text-xs" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                  {t('wfRunner.empty')}
                </div>
              ) : (
                workflows.map((wf) => {
                  const active = wf.id === selectedId;
                  return (
                    <div
                      key={wf.id}
                      onClick={() => setSelectedId(wf.id)}
                      className="mo-hover flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors"
                      style={{
                        borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                          {wf.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          <span>{sourceLabel(wf.source)}</span>
                          <span>· {wf.steps.length} steps</span>
                        </div>
                      </div>
                      {wf.source !== 'builtin' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(wf);
                          }}
                          className="cursor-pointer rounded p-0.5 opacity-60 hover:opacity-100"
                          title={t('common.delete')}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="min-w-0 space-y-3">
              {selectedWf && (
                <>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {selectedWf.name}
                      </h4>
                      <UiButton
                        data-testid="workflow-runner-execute-btn"
                        variant="primary"
                        size="sm"
                        disabled={running}
                        onClick={() => void handleRun()}
                      >
                        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        <span>{dryRun ? t('wfRunner.dryRunBtn') : t('wfRunner.runBtn')}</span>
                      </UiButton>
                    </div>
                    {selectedWf.description && (
                      <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                        {selectedWf.description}
                      </p>
                    )}
                  </div>

                  {selectedWf.inputs.length > 0 && (
                    <div
                      className="space-y-2 rounded-xl border p-3"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                      }}
                    >
                      {selectedWf.inputs.map((spec) => (
                        <div key={spec.name} className="space-y-1">
                          <label className="block text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                            {spec.name}
                            {spec.required && <span className="ml-0.5 text-red-500">*</span>}
                            {spec.description && (
                              <span className="ml-1.5 font-normal opacity-75">{spec.description}</span>
                            )}
                          </label>
                          {spec.type === 'enum' && spec.options?.length ? (
                            <UiSelect
                              variant="field"
                              value={String(inputs[spec.name] ?? spec.options[0])}
                              onChange={(v) => setInputs((cur) => ({ ...cur, [spec.name]: v }))}
                              options={spec.options.map((o) => ({ value: o, label: o }))}
                            />
                          ) : spec.type === 'boolean' ? (
                            <input
                              type="checkbox"
                              checked={Boolean(inputs[spec.name])}
                              onChange={(e) => setInputs((cur) => ({ ...cur, [spec.name]: e.target.checked }))}
                            />
                          ) : (
                            <UiInput
                              type={spec.sensitive ? 'password' : spec.type === 'number' ? 'number' : 'text'}
                              value={String(inputs[spec.name] ?? '')}
                              onChange={(e) => setInputs((cur) => ({ ...cur, [spec.name]: e.target.value }))}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {(activeRun ? activeRun.steps : selectedWf.steps.map((s) => ({
                      stepId: s.id,
                      stepName: s.name,
                      kind: s.action.kind,
                      status: 'pending' as const,
                      durationMs: 0,
                      output: null,
                      error: null,
                      approvalMessage: null,
                      handoffPrompt: null,
                    }))).map((step) => (
                      <div
                        key={step.stepId}
                        className="rounded-xl border p-2.5 text-xs"
                        style={{
                          borderColor:
                            step.status === 'failed'
                              ? 'rgba(220,38,38,0.4)'
                              : step.status === 'waiting_approval'
                                ? 'rgba(217,119,6,0.45)'
                                : step.status === 'completed' || step.status === 'handoff'
                                  ? 'rgba(22,163,74,0.35)'
                                  : 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-canvas)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            {step.status === 'completed' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            ) : step.status === 'failed' ? (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                            ) : step.status === 'waiting_approval' ? (
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                            ) : step.status === 'running' ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                            ) : (
                              <Clock className="h-3.5 w-3.5 shrink-0 opacity-50" />
                            )}
                            <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                              {step.stepName}
                            </span>
                            <span
                              className="shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[10px]"
                              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                            >
                              {stepKindLabel(step.kind)}
                            </span>
                          </div>
                          {step.durationMs > 0 && (
                            <span className="shrink-0 font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {step.durationMs}ms
                            </span>
                          )}
                        </div>
                        {step.error && (
                          <div className="mt-1.5 break-words text-[11px] text-red-500">{step.error}</div>
                        )}
                        {step.approvalMessage && step.status === 'waiting_approval' && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                            <span>{step.approvalMessage}</span>
                            <div className="flex items-center gap-1.5">
                              <UiButton size="sm" variant="primary" disabled={running} onClick={() => void handleApprove(true)}>
                                {t('wfRunner.approve')}
                              </UiButton>
                              <UiButton size="sm" variant="secondary" disabled={running} onClick={() => void handleApprove(false)}>
                                {t('wfRunner.reject')}
                              </UiButton>
                            </div>
                          </div>
                        )}
                        {step.output && (
                          <pre
                            className="mt-1.5 max-h-36 overflow-auto rounded-lg border p-2 font-mono text-[10.5px] whitespace-pre-wrap break-words"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              backgroundColor: 'var(--mo-bg-surface)',
                              color: 'var(--mo-fg-secondary)',
                            }}
                          >
                            {step.output}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>

                  {activeRun &&
                    (activeRun.status === 'failed' ||
                      activeRun.status === 'handoff' ||
                      activeRun.status === 'completed') && (
                    <div className="flex justify-end pt-1">
                      <UiButton
                        data-testid="workflow-runner-handoff-btn"
                        size="sm"
                        variant="primary"
                        onClick={handleHandoff}
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>
                          {activeRun.status === 'failed'
                            ? t('wfRunner.repairInChat')
                            : t('wfRunner.continueInChat')}
                        </span>
                      </UiButton>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <UiInput
                placeholder={t('wfRunner.namePlaceholder')}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <UiInput
                placeholder={t('wfRunner.descPlaceholder')}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              {draftSteps.map((s, idx) => (
                <div
                  key={s.id}
                  className="grid grid-cols-1 items-center gap-2 rounded-xl border p-2 sm:grid-cols-[120px_130px_minmax(0,1fr)_90px_auto]"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                >
                  <UiSelect
                    variant="field"
                    value={s.kind}
                    onChange={(v) =>
                      setDraftSteps((cur) =>
                        cur.map((item, i) => (i === idx ? { ...item, kind: v as DraftStepKind } : item)),
                      )
                    }
                    options={[
                      { value: 'shell', label: 'Shell' },
                      { value: 'mcp', label: 'MCP Tool' },
                      { value: 'assert', label: 'Assert' },
                      { value: 'approval', label: 'Gate' },
                      { value: 'agentPrompt', label: 'AI Handoff' },
                    ]}
                  />
                  <UiInput
                    placeholder={t('wfRunner.stepNamePlaceholder')}
                    value={s.name}
                    onChange={(e) =>
                      setDraftSteps((cur) =>
                        cur.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                      )
                    }
                  />
                  <UiInput
                    placeholder={s.kind === 'mcp' ? 'tool_name' : s.kind === 'shell' ? 'command...' : '...'}
                    value={s.value}
                    onChange={(e) =>
                      setDraftSteps((cur) =>
                        cur.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                      )
                    }
                  />
                  <UiInput
                    placeholder="var"
                    value={s.capture}
                    onChange={(e) =>
                      setDraftSteps((cur) =>
                        cur.map((item, i) => (i === idx ? { ...item, capture: e.target.value } : item)),
                      )
                    }
                  />
                  <button
                    type="button"
                    disabled={draftSteps.length <= 1}
                    onClick={() => setDraftSteps((cur) => cur.filter((_, i) => i !== idx))}
                    className="cursor-pointer rounded p-1 opacity-60 hover:opacity-100 disabled:opacity-25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <UiButton
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setDraftSteps((cur) => [
                      ...cur,
                      { id: `step_${Date.now()}`, name: '', kind: 'shell', value: '', capture: '' },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('wfRunner.addStep')}</span>
                </UiButton>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={saveToWorkspace}
                    onChange={(e) => setSaveToWorkspace(e.target.checked)}
                  />
                  <span>{t('wfRunner.saveToWorkspace')}</span>
                </label>
              </div>
              <UiButton
                size="sm"
                variant="primary"
                disabled={saving || !newName.trim()}
                onClick={() => void handleCreate()}
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wrench className="h-3.5 w-3.5" />}
                <span>{t('wfRunner.saveBtn')}</span>
              </UiButton>
            </div>
          </div>
        )}
      </div>
    </UiModal>
  );
}
