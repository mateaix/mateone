import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Flag,
  Play,
  Plus,
  RefreshCw,
  Target,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSelect,
  UiTextarea,
} from '../../components/ui';

interface SessionGoal {
  id: string;
  sessionId: string;
  accountId: string;
  title: string;
  objective: string;
  acceptanceCriteria: string;
  status: string;
  progressPct: number;
  verdictJson: string | null;
  checkpointsJson: string | null;
  nextCheckAt: number | null;
  createdAt: number;
  updatedAt: number;
}

interface CheckpointItem {
  note: string;
  progressPct: number;
  at: number;
}

const GOAL_TEMPLATES = [
  { id: 'release' },
  { id: 'coverage' },
  { id: 'perf' },
] as const;

function parseCheckpoints(raw: string | null): CheckpointItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function GoalsView() {
  const { t } = useI18n();

  const [goals, setGoals] = useState<SessionGoal[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [sessionId, setSessionId] = useState('sess_goal_ui');
  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState('');

  const [cpNote, setCpNote] = useState('');
  const [cpProgress, setCpProgress] = useState(50);
  const [verdictOutcome, setVerdictOutcome] = useState('achieved');
  const [verdictRationale, setVerdictRationale] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiRequest<SessionGoal[]>('/api/v1/goals');
      setGoals(list);
      const nextId =
        selectedId && list.some((g) => g.id === selectedId) ? selectedId : (list[0]?.id ?? null);
      setSelectedId(nextId);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = goals.find((g) => g.id === selectedId) ?? null;

  const openFromTemplate = (tpl?: (typeof GOAL_TEMPLATES)[number]) => {
    setTitle(tpl ? t(`goals.tpl.${tpl.id}.title`) : '');
    setObjective(tpl ? t(`goals.tpl.${tpl.id}.obj`) : '');
    setAcceptanceCriteria(tpl ? t(`goals.tpl.${tpl.id}.crit`) : '');
    setCreateOpen(true);
  };

  const handleCreateGoal = async () => {
    if (!title.trim() || !objective.trim() || !acceptanceCriteria.trim()) return;
    const created = await apiRequest<SessionGoal>('/api/v1/goals', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: sessionId.trim() || undefined,
        title: title.trim(),
        objective: objective.trim(),
        acceptanceCriteria: acceptanceCriteria.trim(),
      }),
    });
    setCreateOpen(false);
    setSelectedId(created.id);
    setNotice(t('goals.noticeCreated', { title: created.title }));
    await refresh();
  };

  const handleAddCheckpoint = async () => {
    if (!selected || !cpNote.trim()) return;
    await apiRequest(`/api/v1/goals/${selected.id}/checkpoint`, {
      method: 'POST',
      body: JSON.stringify({ note: cpNote.trim(), progressPct: cpProgress }),
    });
    setCpNote('');
    await refresh();
  };

  const handleRecordVerdict = async () => {
    if (!selected) return;
    await apiRequest(`/api/v1/goals/${selected.id}/verdict`, {
      method: 'POST',
      body: JSON.stringify({
        outcome: verdictOutcome,
        rationale: verdictRationale.trim() || `Recorded ${verdictOutcome} verdict`,
      }),
    });
    setVerdictRationale('');
    await refresh();
  };

  const handleCancelGoal = async (id: string) => {
    await apiRequest(`/api/v1/goals/${id}/cancel`, { method: 'POST' });
    await refresh();
  };

  const handleEvaluateDue = async () => {
    const due = await apiRequest<SessionGoal[]>('/api/v1/goals/evaluate-due', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setNotice(t('goals.noticeEvaluated', { count: due.length }));
    await refresh();
  };

  const checkpoints = selected ? parseCheckpoints(selected.checkpointsJson) : [];

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<Target className="h-5 w-5 shrink-0" />}
        title={t('goals.pageTitle')}
        subtitle={t('goals.pageSubtitle')}
        actions={
          <>
            <button
              type="button"
              onClick={() => void handleEvaluateDue()}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('goals.evaluateDue')}</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => openFromTemplate()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('goals.newGoal')}</span>
            </button>
          </>
        }
      />

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-2 text-xs"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-60">✕</button>
        </div>
      )}

      {goals.length === 0 && !loading ? (
        <UiEmptyState
          icon={<Target className="h-6 w-6" />}
          title={t('goals.emptyTitle')}
          description={t('goals.emptyDesc')}
          action={
            <button
              type="button"
              onClick={() => openFromTemplate()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('goals.newGoal')}</span>
            </button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            {GOAL_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => openFromTemplate(tpl)}
                className="mo-hover flex cursor-pointer flex-col justify-between gap-2 rounded-2xl border p-4 text-left"
                style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="text-[13px] font-semibold">{t(`goals.tpl.${tpl.id}.title`)}</div>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t(`goals.tpl.${tpl.id}.obj`)}
                  </p>
                </div>
                <div className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t(`goals.tpl.${tpl.id}.crit`)}
                </div>
              </button>
            ))}
          </div>
        </UiEmptyState>
      ) : (
        <div
          className="grid min-h-[480px] overflow-hidden rounded-2xl border lg:grid-cols-[244px_minmax(0,1fr)] xl:grid-cols-[296px_minmax(0,1fr)]"
          style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
        >
          <aside
            className="space-y-1.5 border-b p-3 lg:border-b-0 lg:border-r"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('goals.listCount', { count: goals.length })}
            </div>
            {goals.map((g) => {
              const active = g.id === selectedId;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedId(g.id)}
                  className={`w-full cursor-pointer space-y-2 rounded-xl border p-3 text-left ${
                    active ? 'shadow-2xs' : 'mo-hover border-transparent'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                    borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{g.title}</span>
                    <span className="shrink-0 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {g.status} · {g.progressPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                    <div
                      className="h-full transition-all"
                      style={{ width: `${g.progressPct}%`, backgroundColor: 'var(--mo-accent-primary)' }}
                    />
                  </div>
                </button>
              );
            })}
          </aside>

          <section className="min-w-0 space-y-4 p-4 sm:p-6">
            {selected && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">{selected.title}</h2>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {selected.objective} · {t('goals.criteriaPrefix')}
                      {selected.acceptanceCriteria}
                    </p>
                  </div>
                  {selected.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void handleCancelGoal(selected.id)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs text-red-500 hover:bg-red-500/10"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t('goals.cancelGoal')}
                    </button>
                  )}
                </div>

                {selected.verdictJson && (
                  <div
                    className="flex items-center gap-2 rounded-xl border p-3 text-xs"
                    style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    <code className="font-mono text-[11px]">{selected.verdictJson}</code>
                  </div>
                )}

                <div className="rounded-xl border p-3.5 space-y-2.5" style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}>
                  <div className="text-xs font-medium">{t('goals.addCheckpoint')}</div>
                  <div className="flex flex-wrap gap-2">
                    <UiInput
                      value={cpNote}
                      onChange={(e) => setCpNote(e.target.value)}
                      placeholder={t('goals.checkpointPlaceholder')}
                      className="min-w-[180px] flex-1"
                    />
                    <UiInput
                      type="number"
                      min={0}
                      max={100}
                      value={cpProgress}
                      onChange={(e) => setCpProgress(Number(e.target.value))}
                      className="w-20"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddCheckpoint()}
                      className="h-9 cursor-pointer rounded-lg px-3.5 text-xs font-medium"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      {t('goals.saveCheckpoint')}
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border p-3.5 space-y-2.5" style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}>
                  <div className="flex items-center gap-1.5 text-xs font-medium">
                    <Flag className="h-3.5 w-3.5 text-amber-500" />
                    <span>{t('goals.recordVerdict')}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <UiSelect
                      variant="field"
                      ariaLabel="Verdict Outcome"
                      className="w-36"
                      value={verdictOutcome}
                      onChange={setVerdictOutcome}
                      options={[
                        { value: 'achieved', label: 'achieved' },
                        { value: 'in_progress', label: 'in_progress' },
                        { value: 'blocked', label: 'blocked' },
                        { value: 'failed', label: 'failed' },
                      ]}
                    />
                    <UiInput
                      value={verdictRationale}
                      onChange={(e) => setVerdictRationale(e.target.value)}
                      placeholder={t('goals.verdictPlaceholder')}
                      className="min-w-[180px] flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRecordVerdict()}
                      className="mo-hover h-9 cursor-pointer rounded-lg border px-3 text-xs font-medium"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      {t('goals.submitVerdict')}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <h3 className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                    Checkpoints ({checkpoints.length})
                  </h3>
                  {checkpoints.map((cp, idx) => (
                    <div
                      key={`${cp.at}-${idx}`}
                      className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
                      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <span>[{cp.progressPct}%] {cp.note}</span>
                      <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {new Date(cp.at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Create Goal Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('goals.modalTitle')}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('goals.cancel')}
            </button>
            <button
              type="button"
              disabled={!title.trim() || !objective.trim() || !acceptanceCriteria.trim()}
              onClick={() => void handleCreateGoal()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('goals.createGoal')}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{t('goals.fieldTitle')}</span>
              <UiInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Goal title" />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Session ID</span>
              <UiInput value={sessionId} onChange={(e) => setSessionId(e.target.value)} placeholder="Session ID" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{t('goals.fieldObjective')}</span>
            <UiTextarea rows={3} value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="Objective..." />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{t('goals.fieldCriteria')}</span>
            <UiInput
              value={acceptanceCriteria}
              onChange={(e) => setAcceptanceCriteria(e.target.value)}
              placeholder="e.g. All CI suites green"
            />
          </label>
        </div>
      </UiModal>
    </div>
  );
}
