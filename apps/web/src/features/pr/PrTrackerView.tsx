import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

interface SessionPrRef {
  id: string;
  sessionId: string;
  provider: string;
  repoSlug: string;
  prNumber: number;
  prUrl: string;
  state: string;
  ciStatus: string;
  mergeable: boolean | null;
  lastCheckedAt: number;
}

interface GithubObservation {
  id: string;
  prRefId: string;
  observationType: string;
  payloadJson: string;
  resolved: boolean;
  createdAt: number;
}

interface AutoReviewProjection {
  id: string;
  sessionId: string;
  prRefId: string;
  status: string;
  summary: string | null;
  updatedAt: number;
}

interface PrDetailView {
  pr: SessionPrRef;
  observations: GithubObservation[];
  autoReview: AutoReviewProjection | null;
}

interface PrActionPlan {
  actions: string[];
  priority: string;
  requiresAgentWakeup: boolean;
}

interface PrActionEvaluationView {
  pr: SessionPrRef;
  plan: PrActionPlan;
  unresolvedObservations: number;
}

interface SessionSummary {
  session: {
    id: string;
    title: string;
  };
}

export function PrTrackerView() {
  const { t } = useI18n();
  const [prs, setPrs] = useState<SessionPrRef[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedPrId, setSelectedPrId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PrDetailView | null>(null);
  const [evaluation, setEvaluation] = useState<PrActionEvaluationView | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState('');
  const [prUrl, setPrUrl] = useState('');
  const [obsType, setObsType] = useState('review_comment');
  const [obsPayload, setObsPayload] = useState('{"note":"Check edge case"}');

  const loadDetail = useCallback(async (prId: string) => {
    const [d, ev] = await Promise.all([
      apiRequest<PrDetailView>(`/api/v1/prs/${prId}`),
      apiRequest<PrActionEvaluationView>(`/api/v1/prs/${prId}/evaluate`, { method: 'POST' }),
    ]);
    setDetail(d);
    setEvaluation(ev);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [prList, sessList] = await Promise.all([
        apiRequest<SessionPrRef[]>('/api/v1/prs'),
        apiRequest<SessionSummary[]>('/api/v1/sessions').catch(() => []),
      ]);
      setPrs(prList);
      setSessions(sessList);
      if (!sessionId && sessList.length > 0) {
        setSessionId(sessList[0].session.id);
      }
      const nextId =
        selectedPrId && prList.some((p) => p.id === selectedPrId)
          ? selectedPrId
          : (prList[0]?.id ?? null);
      setSelectedPrId(nextId);
      if (nextId) {
        await loadDetail(nextId);
      } else {
        setDetail(null);
        setEvaluation(null);
      }
    } finally {
      setLoading(false);
    }
  }, [loadDetail, selectedPrId, sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleAttach = async () => {
    if (!sessionId.trim() || !prUrl.trim()) return;
    const created = await apiRequest<SessionPrRef>('/api/v1/prs', {
      method: 'POST',
      body: JSON.stringify({ sessionId: sessionId.trim(), prUrl: prUrl.trim() }),
    });
    setPrUrl('');
    setSelectedPrId(created.id);
    setNotice(`Attached ${created.provider.toUpperCase()} #${created.prNumber} (${created.repoSlug}).`);
    await refresh();
  };

  const handleResolveObservation = async (obsId: string) => {
    if (!selectedPrId) return;
    await apiRequest(`/api/v1/prs/${selectedPrId}/observations/${obsId}/resolve`, { method: 'POST' });
    await loadDetail(selectedPrId);
  };

  const handleAddObservation = async () => {
    if (!selectedPrId) return;
    await apiRequest(`/api/v1/prs/${selectedPrId}/observations`, {
      method: 'POST',
      body: JSON.stringify({ observationType: obsType, payloadJson: obsPayload }),
    });
    await loadDetail(selectedPrId);
  };

  const handleEvaluate = async () => {
    if (!selectedPrId) return;
    const ev = await apiRequest<PrActionEvaluationView>(`/api/v1/prs/${selectedPrId}/evaluate`, {
      method: 'POST',
    });
    setEvaluation(ev);
    setNotice(`Evaluated actions: ${ev.plan.actions.join(', ') || 'No immediate actions'}`);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <GitPullRequest className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('view.prs.title')}
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--mo-fg-muted)' }}>
            GitHub REST v3 & GitLab REST v4 metadata tracking, automated CI/conflict/review action plans, and auto-review status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('common.refresh')}
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-xs text-blue-500">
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
              Attach PR / MR
            </h2>
            <select
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <option value="">Select session...</option>
              {sessions.map((s) => (
                <option key={s.session.id} value={s.session.id}>
                  {s.session.title} ({s.session.id.slice(0, 10)})
                </option>
              ))}
            </select>
            <input
              value={prUrl}
              onChange={(e) => setPrUrl(e.target.value)}
              placeholder="https://github.com/org/repo/pull/123"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <button
              type="button"
              onClick={() => void handleAttach()}
              className="w-full inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Track PR / MR
            </button>
          </section>

          <section
            className="rounded-xl border p-4 space-y-2"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              Tracked PRs ({prs.length})
            </h2>
            {prs.length === 0 ? (
              <p className="text-xs py-4 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
                No PRs attached to sessions yet.
              </p>
            ) : (
              <div className="space-y-2">
                {prs.map((p) => {
                  const active = p.id === selectedPrId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPrId(p.id);
                        void loadDetail(p.id);
                      }}
                      className="w-full text-left cursor-pointer rounded-lg border p-3"
                      style={{
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                        borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">
                          {p.repoSlug} #{p.prNumber}
                        </span>
                        <span className="text-[10px] rounded px-1.5 py-0.5 border" style={{ borderColor: 'var(--mo-border-default)' }}>
                          {p.provider}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        <span>State: {p.state}</span>
                        <span>· CI: {p.ciStatus}</span>
                        <span>· Mergeable: {p.mergeable === null ? 'unknown' : p.mergeable ? 'yes' : 'conflict'}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {detail ? (
            <section
              className="rounded-xl border p-4 space-y-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <a
                    href={detail.pr.prUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
                  >
                    {detail.pr.repoSlug} #{detail.pr.prNumber}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--mo-fg-muted)' }}>
                    Provider: {detail.pr.provider} · State: {detail.pr.state} · CI: {detail.pr.ciStatus} · Mergeable:{' '}
                    {detail.pr.mergeable === null ? 'unknown' : detail.pr.mergeable ? 'clean' : 'conflict'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleEvaluate()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  <Play className="h-3.5 w-3.5" />
                  Evaluate Actions
                </button>
              </div>

              {evaluation && (
                <div
                  className="rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium">Priority: {evaluation.plan.priority}</span>
                    {evaluation.plan.actions.map((action) => (
                      <span
                        key={action}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          action === 'READY_TO_MERGE'
                            ? 'bg-emerald-500/20 text-emerald-600'
                            : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        {action}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    Agent wakeup: {evaluation.plan.requiresAgentWakeup ? 'yes' : 'no'}
                  </span>
                </div>
              )}

              {detail.autoReview && (
                <div
                  className="rounded-lg border p-3 space-y-1"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <div className="text-xs font-medium flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-blue-400" />
                    Auto-Review Status: {detail.autoReview.status}
                  </div>
                  {detail.autoReview.summary && (
                    <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {detail.autoReview.summary}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                  Observations ({detail.observations.length})
                </h3>
                <div className="grid gap-2 sm:grid-cols-4">
                  <select
                    value={obsType}
                    onChange={(e) => setObsType(e.target.value)}
                    className="rounded border px-2.5 py-1.5 text-xs bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <option value="review_comment">review_comment</option>
                    <option value="ci_failure">ci_failure</option>
                    <option value="merge_conflict">merge_conflict</option>
                    <option value="changes_requested">changes_requested</option>
                  </select>
                  <input
                    value={obsPayload}
                    onChange={(e) => setObsPayload(e.target.value)}
                    className="sm:col-span-2 rounded border px-2.5 py-1.5 text-xs font-mono bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddObservation()}
                    className="cursor-pointer rounded border px-2.5 py-1.5 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Record Observation
                  </button>
                </div>

                {detail.observations.map((obs) => (
                  <div
                    key={obs.id}
                    className="rounded-lg border p-3 flex items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        {obs.resolved ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                        )}
                        <span>{obs.observationType}</span>
                      </div>
                      <div className="text-[11px] font-mono truncate mt-0.5" style={{ color: 'var(--mo-fg-muted)' }}>
                        {obs.payloadJson}
                      </div>
                    </div>
                    {!obs.resolved && (
                      <button
                        type="button"
                        onClick={() => void handleResolveObservation(obs.id)}
                        className="cursor-pointer rounded bg-emerald-500/20 px-2.5 py-1 text-[11px] text-emerald-200"
                      >
                        Resolve
                      </button>
                    )}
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
              Attach a GitHub PR or GitLab MR to inspect CI status, observations, and action plans.
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
