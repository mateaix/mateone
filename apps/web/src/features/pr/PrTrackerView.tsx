import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSelect,
} from '../../components/ui';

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
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const selectedPrIdRef = useRef<string | null>(selectedPrId);
  selectedPrIdRef.current = selectedPrId;
  const recheckedKeysRef = useRef<Set<string>>(new Set());

  const [attachOpen, setAttachOpen] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [prUrl, setPrUrl] = useState('');
  const [obsType, setObsType] = useState('review_comment');
  const [obsPayload, setObsPayload] = useState('{"note":"Check edge case"}');

  const loadDetail = useCallback(async (prId: string) => {
    const [d, ev] = await Promise.all([
      apiRequest<PrDetailView>(`/api/v1/prs/${prId}`),
      apiRequest<PrActionEvaluationView>(`/api/v1/prs/${prId}/evaluate`, { method: 'POST' }),
    ]);
    if (selectedPrIdRef.current && selectedPrIdRef.current !== prId) return;
    setDetail(d);
    setEvaluation(ev);
  }, []);

  const clearRecheckKeysForPr = useCallback((prId: string) => {
    const prefix = `${prId}:`;
    for (const key of recheckedKeysRef.current) {
      if (key.startsWith(prefix)) {
        recheckedKeysRef.current.delete(key);
      }
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      recheckedKeysRef.current.clear();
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
      selectedPrIdRef.current = nextId;
      setSelectedPrId(nextId);
      if (nextId) {
        await loadDetail(nextId);
      } else {
        setDetail(null);
        setEvaluation(null);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('pr.emptyDesc'));
    } finally {
      setLoading(false);
    }
  }, [loadDetail, selectedPrId, sessionId, t]);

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
    setAttachOpen(false);
    setSelectedPrId(created.id);
    setNotice(
      t('pr.attachedNotice', {
        provider: created.provider.toUpperCase(),
        number: created.prNumber,
        repo: created.repoSlug,
      }),
    );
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
    setNotice(
      t('pr.evaluatedNotice', {
        actions: ev.plan.actions.join(', ') || t('pr.noImmediateActions'),
      }),
    );
  };

  const syncSinglePr = useCallback(
    async (prId: string, silent: boolean) => {
      if (!silent) {
        setSyncing(true);
        clearRecheckKeysForPr(prId);
      }
      try {
        const updated = await apiRequest<SessionPrRef>(`/api/v1/prs/${prId}/sync`, {
          method: 'POST',
        });
        setPrs((prev) => prev.map((item) => (item.id === prId ? updated : item)));
        if (selectedPrIdRef.current !== prId) return;
        await loadDetail(prId);
        if (!silent) {
          setNotice(
            t('pr.syncedNotice', {
              repo: updated.repoSlug,
              number: updated.prNumber,
            }),
          );
        }
      } catch (err) {
        if (!silent && selectedPrIdRef.current === prId) {
          setNotice(err instanceof Error ? err.message : t('pr.emptyDesc'));
        }
      } finally {
        if (!silent) setSyncing(false);
      }
    },
    [clearRecheckKeysForPr, loadDetail, t],
  );

  useEffect(() => {
    const activePr = detail?.pr;
    if (!activePr || activePr.state !== 'open' || activePr.mergeable !== null) return;
    const recheckKey = `${activePr.id}:${activePr.lastCheckedAt}`;
    if (recheckedKeysRef.current.has(recheckKey)) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleOnce = () => {
      if (timer || recheckedKeysRef.current.has(recheckKey)) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      timer = setTimeout(() => {
        recheckedKeysRef.current.add(recheckKey);
        void syncSinglePr(activePr.id, true);
      }, 2500);
    };

    scheduleOnce();
    const onVis = () => scheduleOnce();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVis);
    }
    return () => {
      if (timer) clearTimeout(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVis);
      }
    };
  }, [detail?.pr, syncSinglePr]);

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<GitPullRequest className="h-5 w-5 shrink-0" />}
        title={t('pr.title')}
        subtitle={t('pr.subtitle')}
        actions={
          <>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label={t('common.refresh')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setAttachOpen(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('pr.trackBtn')}</span>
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

      {prs.length === 0 && !loading ? (
        <UiEmptyState
          icon={<GitPullRequest className="h-6 w-6" />}
          title={t('pr.emptyTitle')}
          description={t('pr.emptyDesc')}
          action={
            <button
              type="button"
              onClick={() => setAttachOpen(true)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('pr.trackBtn')}</span>
            </button>
          }
        />
      ) : (
        <div
          className="grid min-h-[480px] overflow-hidden rounded-2xl border lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[288px_minmax(0,1fr)]"
          style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
        >
          <aside
            className="space-y-1.5 border-b p-3 lg:border-b-0 lg:border-r"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('pr.trackedCount', { count: prs.length })}
            </div>
            {prs.map((p) => {
              const active = p.id === selectedPrId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    selectedPrIdRef.current = p.id;
                    setSelectedPrId(p.id);
                    void loadDetail(p.id);
                  }}
                  className={`w-full cursor-pointer rounded-xl border p-3 text-left ${
                    active ? 'shadow-2xs' : 'mo-hover border-transparent'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                    borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">
                      {p.repoSlug} #{p.prNumber}
                    </span>
                    <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>{p.provider}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span>{p.state}</span>
                    <span>· CI: {p.ciStatus}</span>
                  </div>
                </button>
              );
            })}
          </aside>

          <section className="min-w-0 space-y-4 p-4 sm:p-6">
            {detail && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <a
                      href={detail.pr.prUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-base font-semibold hover:underline"
                    >
                      {detail.pr.repoSlug} #{detail.pr.prNumber}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span>
                        {detail.pr.provider} · {detail.pr.state} · CI: {detail.pr.ciStatus} · {t('pr.mergeableLabel')}:
                      </span>
                      {detail.pr.mergeable === null && detail.pr.state === 'open' ? (
                        <span className="inline-flex items-center gap-1 text-amber-500">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>{t('pr.mergeableChecking')}</span>
                        </span>
                      ) : detail.pr.mergeable === null ? (
                        <span>{t('pr.mergeableUnknown')}</span>
                      ) : detail.pr.mergeable ? (
                        <span className="text-emerald-500">{t('pr.mergeableClean')}</span>
                      ) : (
                        <span className="text-rose-500">{t('pr.mergeableConflict')}</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => selectedPrId && void syncSinglePr(selectedPrId, false)}
                      className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                      {t('pr.syncBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEvaluate()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {t('pr.evaluateActions')}
                    </button>
                  </div>
                </div>

                {evaluation && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
                    style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium">
                        {t('pr.priorityLabel', { priority: evaluation.plan.priority })}
                      </span>
                      {evaluation.plan.actions.map((action) => (
                        <span
                          key={action}
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            action === 'READY_TO_MERGE'
                              ? 'bg-emerald-500/20 text-emerald-500'
                              : 'bg-amber-500/20 text-amber-500'
                          }`}
                        >
                          {action}
                        </span>
                      ))}
                    </div>
                    <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('pr.agentWakeupLabel', {
                        val: evaluation.plan.requiresAgentWakeup ? t('pr.yes') : t('pr.no'),
                      })}
                    </span>
                  </div>
                )}

                {detail.autoReview && (
                  <div
                    className="rounded-xl border p-3.5 space-y-1"
                    style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <ShieldCheck className="h-4 w-4 text-blue-500" />
                      {t('pr.autoReviewLabel', { status: detail.autoReview.status })}
                    </div>
                    {detail.autoReview.summary && (
                      <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>{detail.autoReview.summary}</p>
                    )}
                  </div>
                )}

                <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <h3 className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('pr.observationsCount', { count: detail.observations.length })}
                  </h3>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <UiSelect
                      variant="field"
                      ariaLabel={t('pr.observationTypeLabel')}
                      value={obsType}
                      onChange={setObsType}
                      options={[
                        { value: 'review_comment', label: 'review_comment' },
                        { value: 'ci_failure', label: 'ci_failure' },
                        { value: 'merge_conflict', label: 'merge_conflict' },
                        { value: 'changes_requested', label: 'changes_requested' },
                      ]}
                    />
                    <UiInput
                      value={obsPayload}
                      onChange={(e) => setObsPayload(e.target.value)}
                      className="font-mono sm:col-span-2"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddObservation()}
                      className="mo-hover h-9 cursor-pointer rounded-lg border px-2.5 text-xs font-medium"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      {t('pr.recordObservation')}
                    </button>
                  </div>

                  {detail.observations.map((obs) => (
                    <div
                      key={obs.id}
                      className="flex items-center justify-between gap-2 rounded-xl border p-3"
                      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-medium">
                          {obs.resolved ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                          )}
                          <span>{obs.observationType}</span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {obs.payloadJson}
                        </div>
                      </div>
                      {!obs.resolved && (
                        <button
                          type="button"
                          onClick={() => void handleResolveObservation(obs.id)}
                          className="cursor-pointer rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-500"
                        >
                          {t('pr.resolveBtn')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Attach PR / MR Modal */}
      <UiModal
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        title={t('pr.attachModalTitle')}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAttachOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('pr.cancel')}
            </button>
            <button
              type="button"
              disabled={!sessionId.trim() || !prUrl.trim()}
              onClick={() => void handleAttach()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('pr.startTracking')}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{t('pr.targetSession')}</span>
            <UiSelect
              variant="field"
              ariaLabel={t('pr.targetSession')}
              placeholder={t('pr.selectSessionPlaceholder')}
              value={sessionId}
              onChange={setSessionId}
              options={[
                { value: '', label: t('pr.selectSessionPlaceholder') },
                ...sessions.map((s) => ({
                  value: s.session.id,
                  label: `${s.session.title} (${s.session.id.slice(0, 10)})`,
                })),
              ]}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{t('pr.urlLabel')}</span>
            <UiInput
              value={prUrl}
              onChange={(e) => setPrUrl(e.target.value)}
              placeholder="https://github.com/org/repo/pull/123"
            />
          </label>
        </div>
      </UiModal>
    </div>
  );
}
