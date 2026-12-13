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
    setTitle('');
    setObjective('');
    setAcceptanceCriteria('');
    setSelectedId(created.id);
    setNotice(`Created goal "${created.title}".`);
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
    setNotice(`Evaluated ${due.length} due active goal(s).`);
    await refresh();
  };

  const checkpoints = selected ? parseCheckpoints(selected.checkpointsJson) : [];

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <Target className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('view.goals.title')}
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--mo-fg-muted)' }}>
            Autonomous session objectives, periodic checkpoints, acceptance criteria, and final goal verdicts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleEvaluateDue()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <Play className="h-3.5 w-3.5" />
            Evaluate Due Goals
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-xs text-blue-300">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              New Long-Running Goal
            </h2>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Goal title"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <input
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              placeholder="Session ID"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <textarea
              rows={2}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="Objective..."
              className="w-full rounded-lg border p-2.5 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <input
              value={acceptanceCriteria}
              onChange={(e) => setAcceptanceCriteria(e.target.value)}
              placeholder="Acceptance criteria (e.g. All CI suites green)"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <button
              type="button"
              onClick={() => void handleCreateGoal()}
              className="w-full inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Create Goal
            </button>
          </section>

          <section
            className="rounded-xl border p-4 space-y-2"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              Goals ({goals.length})
            </h2>
            {goals.map((g) => {
              const active = g.id === selectedId;
              return (
                <div
                  key={g.id}
                  onClick={() => setSelectedId(g.id)}
                  className="cursor-pointer rounded-lg border p-3 space-y-2"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{g.title}</span>
                    <span className="text-[10px] rounded px-1.5 py-0.5 border" style={{ borderColor: 'var(--mo-border-default)' }}>
                      {g.status} · {g.progressPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full overflow-hidden bg-zinc-800">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${g.progressPct}%`,
                        backgroundColor: 'var(--mo-accent-primary)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </section>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {selected ? (
            <section
              className="rounded-xl border p-4 space-y-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{selected.title}</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--mo-fg-muted)' }}>
                    {selected.objective} · Criteria: {selected.acceptanceCriteria}
                  </p>
                </div>
                {selected.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => void handleCancelGoal(selected.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border px-2.5 py-1.5 text-xs text-red-400"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Cancel Goal
                  </button>
                )}
              </div>

              {selected.verdictJson && (
                <div
                  className="rounded-lg border p-3 flex items-center gap-2 text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  <code className="font-mono text-[11px]">{selected.verdictJson}</code>
                </div>
              )}

              {/* Record Checkpoint */}
              <div
                className="rounded-lg border p-3 space-y-2"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="text-xs font-medium">Add Progress Checkpoint</div>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={cpNote}
                    onChange={(e) => setCpNote(e.target.value)}
                    placeholder="Checkpoint note..."
                    className="flex-1 rounded border px-2.5 py-1.5 text-xs bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={cpProgress}
                    onChange={(e) => setCpProgress(Number(e.target.value))}
                    className="w-20 rounded border px-2 py-1.5 text-xs bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddCheckpoint()}
                    className="cursor-pointer rounded px-3 py-1.5 text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                  >
                    Save Checkpoint
                  </button>
                </div>
              </div>

              {/* Record Verdict */}
              <div
                className="rounded-lg border p-3 space-y-2"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="text-xs font-medium flex items-center gap-1.5">
                  <Flag className="h-3.5 w-3.5 text-amber-400" />
                  Record Final Verdict
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={verdictOutcome}
                    onChange={(e) => setVerdictOutcome(e.target.value)}
                    className="rounded border px-2.5 py-1.5 text-xs bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <option value="achieved">achieved</option>
                    <option value="in_progress">in_progress</option>
                    <option value="blocked">blocked</option>
                    <option value="failed">failed</option>
                  </select>
                  <input
                    value={verdictRationale}
                    onChange={(e) => setVerdictRationale(e.target.value)}
                    placeholder="Verdict rationale..."
                    className="flex-1 rounded border px-2.5 py-1.5 text-xs bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleRecordVerdict()}
                    className="cursor-pointer rounded border px-3 py-1.5 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Submit Verdict
                  </button>
                </div>
              </div>

              {/* Checkpoints Timeline */}
              <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                  Checkpoints ({checkpoints.length})
                </h3>
                {checkpoints.map((cp, idx) => (
                  <div
                    key={`${cp.at}-${idx}`}
                    className="rounded-lg border p-2.5 flex items-center justify-between text-xs"
                    style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <span>
                      [{cp.progressPct}%] {cp.note}
                    </span>
                    <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {new Date(cp.at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section
              className="rounded-xl border p-8 text-center text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              Create a long-running goal to track checkpoints and verdicts.
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
