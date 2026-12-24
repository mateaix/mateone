import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Play,
  RefreshCw,
  ShieldAlert,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  enterpriseAutomationApi,
  type ImApprovalCard,
  type PipelineRunRecord,
  type PipelineTemplate,
} from '../../lib/enterpriseAutomation';
import { ENTERPRISE_EVENT_NAME, type EnterpriseRealtimeEvent } from '../../lib/enterpriseEventStream';
import { copyTextToClipboard } from '../../lib/clipboard';
import { getConnectionConfig } from '../../lib/connection';
import { useI18n } from '../../i18n';

export function EnterprisePipelinesPanel() {
  const { t } = useI18n();
  const [pipelines, setPipelines] = useState<PipelineTemplate[]>([]);
  const [runs, setRuns] = useState<PipelineRunRecord[]>([]);
  const [approvals, setApprovals] = useState<ImApprovalCard[]>([]);
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'resolved'>('all');
  const [online, setOnline] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadAll = useCallback(async (filter: 'all' | 'pending' | 'resolved' = approvalFilter) => {
    const seq = ++loadSeqRef.current;
    try {
      const [tplRes, runList, apprList] = await Promise.all([
        enterpriseAutomationApi.listPipelines(),
        enterpriseAutomationApi.listRuns(),
        enterpriseAutomationApi.listApprovals(filter),
      ]);
      if (seq !== loadSeqRef.current) return;
      setPipelines(tplRes.pipelines);
      setOnline(tplRes.online);
      setRuns(runList);
      setApprovals(apprList);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setNotice(err instanceof Error ? err.message : String(err));
    }
  }, [approvalFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onEnterpriseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EnterpriseRealtimeEvent>).detail;
      if (detail?.topic === 'enterprise.approval.updated') {
        void loadAll();
      }
    };
    window.addEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    return () => window.removeEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
  }, [loadAll]);

  const localizePipelineName = (pipelineId: string | undefined, fallback: string) => {
    if (
      pipelineId === 'pr-auto-review' ||
      pipelineId === 'incident-auto-triage' ||
      pipelineId === 'nightly-cost-quality-digest'
    ) {
      return t(`pipelines.tpl.${pipelineId}.name`);
    }
    return fallback;
  };

  const handleTrigger = async (tpl: PipelineTemplate) => {
    setBusyId(tpl.id);
    setNotice(null);
    try {
      const displayName = localizePipelineName(tpl.id, tpl.name);
      const run = await enterpriseAutomationApi.triggerPipeline(tpl.id, {
        eventSource: tpl.triggerType,
        summary: t(`pipelines.sampleSummary.${tpl.id}`),
        requestedBy: 'manual-test',
        channel: tpl.defaultChannel,
      });
      setNotice(
        run.status === 'awaiting_approval'
          ? t('pipelines.triggeredAwaiting', { name: displayName })
          : t('pipelines.triggeredCompleted', { name: displayName }),
      );
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Trigger failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleDecide = async (card: ImApprovalCard, decision: 'approve' | 'reject') => {
    setBusyId(card.id);
    setNotice(null);
    try {
      const linkedRun = card.pipelineRunId ? runs.find((r) => r.id === card.pipelineRunId) : undefined;
      const displayTitle = localizePipelineName(linkedRun?.pipelineId, card.title);
      await enterpriseAutomationApi.decideApproval(card.id, decision);
      setNotice(
        decision === 'approve'
          ? t('approvals.approvedNotice', { title: displayTitle })
          : t('approvals.rejectedNotice', { title: displayTitle }),
      );
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Decision failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyWebhook = async (tpl: PipelineTemplate) => {
    const base = (getConnectionConfig().backendUrl || 'http://127.0.0.1:18080').replace(/\/+$/, '');
    await copyTextToClipboard(`${base}${tpl.webhookPath}`);
    setCopiedId(tpl.id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1500);
  };

  const statusColor = (status: string) => {
    if (status === 'approved' || status === 'approved_executed' || status === 'completed') return '#059669';
    if (status === 'rejected' || status === 'rejected_cancelled') return '#ef4444';
    return '#d97706';
  };

  const statusLabel = (status: string) => {
    const map: Record<string, string> = {
      awaiting_approval: t('pipelines.status.awaitingApproval'),
      approved_executed: t('pipelines.status.approvedExecuted'),
      rejected_cancelled: t('pipelines.status.rejectedCancelled'),
      completed: t('pipelines.status.completed'),
      pending: t('approvals.status.pending'),
      approved: t('approvals.status.approved'),
      rejected: t('approvals.status.rejected'),
    };
    return map[status] ?? status;
  };

  return (
    <section
      data-testid="enterprise-pipelines-panel"
      className="space-y-4 rounded-2xl border p-5"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Webhook className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('pipelines.title')}
            </h3>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: online ? 'rgba(16,185,129,0.14)' : 'var(--mo-pill-bg)',
                color: online ? '#059669' : 'var(--mo-fg-muted)',
              }}
            >
              {online ? t('pipelines.onlineBadge') : t('pipelines.offlineBadge')}
            </span>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('pipelines.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <RefreshCw className="h-3 w-3" />
          <span>{t('common.refresh')}</span>
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-accent-primary)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {notice}
        </div>
      )}

      {/* 3 Headless Pipeline Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {pipelines.map((tpl) => (
          <div
            key={tpl.id}
            data-testid={`enterprise-pipeline-${tpl.id}`}
            className="flex flex-col justify-between gap-3 rounded-xl border p-3.5"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {t(`pipelines.tpl.${tpl.id}.name`)}
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: tpl.riskLevel === 'high' ? 'rgba(239,68,68,0.12)' : 'rgba(16,185,129,0.12)',
                    color: tpl.riskLevel === 'high' ? '#ef4444' : '#059669',
                  }}
                >
                  {tpl.requiresApproval ? t('pipelines.approvalRequired') : t('pipelines.autoRun')}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                {t(`pipelines.tpl.${tpl.id}.desc`)}
              </p>
              <div className="flex items-center gap-1.5 pt-1 text-[10px] font-mono" style={{ color: 'var(--mo-fg-secondary)' }}>
                <span className="rounded border px-1.5 py-0.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                  {tpl.defaultChannel}
                </span>
                <span className="truncate opacity-80">{tpl.webhookPath}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid={`pipeline-trigger-${tpl.id}`}
                disabled={!online || busyId === tpl.id}
                onClick={() => void handleTrigger(tpl)}
                className="mo-hover inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--mo-accent-primary)' }}
              >
                <Play className="h-3 w-3" />
                <span>{t('pipelines.triggerTestBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyWebhook(tpl)}
                className="mo-hover inline-flex cursor-pointer items-center justify-center rounded-lg border px-2 py-1.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
                title={t('pipelines.copyWebhookBtn')}
              >
                {copiedId === tpl.id ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* IM Approval Cards Inbox */}
      <div
        data-testid="im-approval-inbox"
        className="space-y-2.5 rounded-xl border p-4"
        style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            <span>{t('approvals.title')}</span>
          </div>
          <div className="flex items-center gap-1">
            {(['all', 'pending', 'resolved'] as const).map((f) => {
              const active = approvalFilter === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setApprovalFilter(f)}
                  className="mo-hover cursor-pointer rounded-full border px-2.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  {t(`approvals.filter.${f}`)}
                </button>
              );
            })}
          </div>
        </div>

        {approvals.length === 0 ? (
          <div className="py-3 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('approvals.empty')}
          </div>
        ) : (
          <div className="space-y-2">
            {approvals.slice(0, 6).map((card) => (
              <div
                key={card.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {localizePipelineName(
                        card.pipelineRunId ? runs.find((r) => r.id === card.pipelineRunId)?.pipelineId : undefined,
                        card.title,
                      )}
                    </span>
                    <span className="rounded-full px-2 py-0.5 font-mono text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                      {card.channel}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: statusColor(card.status) }}
                    >
                      {statusLabel(card.status)}
                    </span>
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {card.summary}
                  </div>
                </div>

                {card.status === 'pending' && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="approval-approve-btn"
                      disabled={busyId === card.id}
                      onClick={() => void handleDecide(card, 'approve')}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-600"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t('approvals.approveBtn')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="approval-reject-btn"
                      disabled={busyId === card.id}
                      onClick={() => void handleDecide(card, 'reject')}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-500"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>{t('approvals.rejectBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Runs */}
      {runs.length > 0 && (
        <div data-testid="pipeline-runs-list" className="space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('pipelines.recentRunsTitle')}
          </div>
          {runs.slice(0, 5).map((run) => (
            <div
              key={run.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px]"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                  {localizePipelineName(run.pipelineId, run.pipelineName)}
                </span>
                <span className="truncate" style={{ color: 'var(--mo-fg-muted)' }}>
                  {run.summary}
                </span>
              </div>
              <span className="shrink-0 font-semibold" style={{ color: statusColor(run.status) }}>
                {statusLabel(run.status)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
