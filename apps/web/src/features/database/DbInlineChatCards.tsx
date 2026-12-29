import { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, ShieldAlert, X } from 'lucide-react';
import {
  approveDbProposal,
  executeGuardedDbSql,
  listDbProposals,
  openDbDrawer,
  type DbInspectionReport,
  type DbSqlProposal,
  type QueryResult,
} from './dbApi';
import { DbInspectionReportPanel } from './DbInspectionReportPanel';
import { DbQueryResultCard } from './DbQueryResultCard';

interface RawDbToolLike {
  name?: string;
  toolName?: string;
  output?: string;
  outputPreview?: string;
}

export interface InlineDbQueryArtifact {
  key: string;
  connectionId?: string;
  result: QueryResult;
}

export interface InlineDbApprovalArtifact {
  proposalId: string;
  connectionId: string;
  sql: string;
  classification: string;
  warnings: string[];
  explainPreview?: string;
}

export interface DbInlineArtifacts {
  queries: InlineDbQueryArtifact[];
  inspections: DbInspectionReport[];
  approvals: InlineDbApprovalArtifact[];
}

function stripUntrustedBanner(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[UNTRUSTED DATABASE CONTENT')) {
    const nl = trimmed.indexOf('\n');
    if (nl >= 0) return trimmed.slice(nl + 1).trim();
  }
  return trimmed;
}

function tryParseJson(raw: string): unknown {
  const cleaned = stripUntrustedBanner(raw);
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function collectFromPayload(
  raw: string,
  toolName: string,
  queries: Map<string, InlineDbQueryArtifact>,
  inspections: Map<string, DbInspectionReport>,
  approvals: Map<string, InlineDbApprovalArtifact>,
): void {
  const parsed = tryParseJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const obj = parsed as Record<string, unknown>;

  // Unwrap MCP content envelope: { content: [{ type: 'text', text }] }
  if (Array.isArray(obj.content)) {
    for (const item of obj.content) {
      if (item && typeof item === 'object') {
        const text = (item as Record<string, unknown>).text;
        if (typeof text === 'string') {
          collectFromPayload(text, toolName, queries, inspections, approvals);
        }
      }
    }
  }

  // 1. Query result (db_query_readonly)
  if (
    Array.isArray(obj.columns) &&
    Array.isArray(obj.rows) &&
    typeof obj.executedSql === 'string'
  ) {
    const connId = typeof obj.connectionId === 'string' ? obj.connectionId : undefined;
    const key = `${connId ?? ''}:${obj.executedSql}:${obj.rows.length}`;
    if (!queries.has(key)) {
      queries.set(key, {
        key,
        connectionId: connId,
        result: {
          columns: obj.columns.map(String),
          columnTypes: Array.isArray(obj.columnTypes) ? obj.columnTypes.map(String) : [],
          rows: obj.rows as unknown[][],
          rowCount: typeof obj.rowCount === 'number' ? obj.rowCount : obj.rows.length,
          affectedRows: typeof obj.affectedRows === 'number' ? obj.affectedRows : undefined,
          elapsedMs: typeof obj.elapsedMs === 'number' ? obj.elapsedMs : 0,
          truncated: Boolean(obj.truncated),
          limitInjected: Boolean(obj.limitInjected),
          maskedColumns: Array.isArray(obj.maskedColumns) ? obj.maskedColumns.map(String) : [],
          executedSql: obj.executedSql,
        },
      });
    }
    return;
  }

  // 2. Deep health inspection report (db_health_inspect)
  if (typeof obj.healthScore === 'number' && Array.isArray(obj.findings)) {
    const connId = typeof obj.connectionId === 'string' ? obj.connectionId : 'unknown';
    const ts = typeof obj.inspectedAtMs === 'number' ? obj.inspectedAtMs : 0;
    const key = `${connId}:${ts}:${obj.healthScore}`;
    if (!inspections.has(key)) {
      inspections.set(key, {
        connectionId: connId,
        name: typeof obj.name === 'string' ? obj.name : typeof obj.connectionName === 'string' ? obj.connectionName : undefined,
        engine: (typeof obj.engine === 'string' ? obj.engine : 'postgresql') as DbInspectionReport['engine'],
        variant: typeof obj.variant === 'string' ? obj.variant : 'Database',
        version: typeof obj.version === 'string' ? obj.version : '',
        inspectedAtMs: ts || undefined,
        elapsedMs: typeof obj.elapsedMs === 'number' ? obj.elapsedMs : undefined,
        healthScore: obj.healthScore,
        grade: typeof obj.grade === 'string' ? obj.grade : '-',
        summary: typeof obj.summary === 'string' ? obj.summary : '',
        metrics: obj.metrics && typeof obj.metrics === 'object' ? (obj.metrics as Record<string, unknown>) : {},
        checks: Array.isArray(obj.checks) ? (obj.checks as DbInspectionReport['checks']) : undefined,
        findings: obj.findings as DbInspectionReport['findings'],
        skippedChecks: Array.isArray(obj.skippedChecks) ? (obj.skippedChecks as DbInspectionReport['skippedChecks']) : [],
        markdown: typeof obj.markdown === 'string' ? obj.markdown : undefined,
      });
    }
    return;
  }

  // 3. Guarded write/DDL approval ticket (db_execute_guarded)
  if (obj.status === 'approval_required' && typeof obj.proposalId === 'string' && obj.proposalId.trim()) {
    const pid = obj.proposalId.trim();
    if (!approvals.has(pid)) {
      approvals.set(pid, {
        proposalId: pid,
        connectionId: typeof obj.connectionId === 'string' ? obj.connectionId : '',
        sql: typeof obj.sql === 'string' ? obj.sql : '',
        classification: typeof obj.classification === 'string' ? obj.classification : 'guarded_write',
        warnings: Array.isArray(obj.warnings) ? obj.warnings.map(String) : [],
        explainPreview: typeof obj.explainPreview === 'string' ? obj.explainPreview : undefined,
      });
    }
  }
}

export function extractDbInlineArtifacts(tools: RawDbToolLike[]): DbInlineArtifacts {
  const queries = new Map<string, InlineDbQueryArtifact>();
  const inspections = new Map<string, DbInspectionReport>();
  const approvals = new Map<string, InlineDbApprovalArtifact>();

  for (const tool of tools) {
    const rawName = (tool.name ?? tool.toolName ?? '').toLowerCase();
    const rawOut = tool.output ?? tool.outputPreview ?? '';
    if (!rawOut) continue;
    if (
      rawName &&
      !rawName.startsWith('db_') &&
      !rawOut.includes('"executedSql"') &&
      !rawOut.includes('"healthScore"') &&
      !rawOut.includes('approval_required')
    ) {
      continue;
    }
    collectFromPayload(rawOut, rawName, queries, inspections, approvals);
  }

  return {
    queries: Array.from(queries.values()),
    inspections: Array.from(inspections.values()),
    approvals: Array.from(approvals.values()),
  };
}

function dispatchQuickSend(text: string) {
  window.dispatchEvent(new CustomEvent('mateone:chat-quick-send', { detail: { text } }));
}

export function DbInlineChatCards({ tools }: { tools: RawDbToolLike[] }) {
  const artifacts = useMemo(() => extractDbInlineArtifacts(tools), [tools]);
  const [liveProposals, setLiveProposals] = useState<Record<string, DbSqlProposal>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneStatus, setDoneStatus] = useState<Record<string, string>>({});

  const proposalIdsKey = useMemo(
    () => artifacts.approvals.map((a) => a.proposalId).sort().join(','),
    [artifacts.approvals],
  );

  useEffect(() => {
    if (artifacts.approvals.length === 0) return;
    let cancelled = false;
    void listDbProposals()
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        const map: Record<string, DbSqlProposal> = {};
        for (const p of list) map[p.id] = p;
        setLiveProposals(map);
      })
      .catch(() => {
        // Keep snapshot if runtime unreachable
      });
    return () => {
      cancelled = true;
    };
  }, [proposalIdsKey, artifacts.approvals.length]);

  if (
    artifacts.queries.length === 0 &&
    artifacts.inspections.length === 0 &&
    artifacts.approvals.length === 0
  ) {
    return null;
  }

  const handleProposalAction = async (
    item: InlineDbApprovalArtifact,
    approve: boolean,
    continueChat: boolean,
  ) => {
    const live = liveProposals[item.proposalId];
    const connId = live?.connectionId || item.connectionId;
    const sql = live?.sql || item.sql;
    if (!connId) {
      setErrorMsg('缺少连接 ID，请前往审计台处理。');
      return;
    }
    setBusyId(item.proposalId);
    setErrorMsg(null);
    try {
      const updated = await approveDbProposal(connId, item.proposalId, approve);
      setLiveProposals((prev) => ({ ...prev, [updated.id]: updated }));
      if (!approve) {
        setDoneStatus((prev) => ({ ...prev, [item.proposalId]: '已拒绝' }));
        return;
      }
      if (updated.approvalToken) {
        const res = await executeGuardedDbSql(connId, sql, updated.approvalToken);
        const affected = res.affectedRows ?? res.rowCount;
        setDoneStatus((prev) => ({
          ...prev,
          [item.proposalId]: `已执行（影响 ${affected} 行，${res.elapsedMs}ms）`,
        }));
        if (continueChat) {
          dispatchQuickSend(
            `已批准并执行 SQL（提案 ${item.proposalId}，影响 ${affected} 行，耗时 ${res.elapsedMs}ms）。请确认结果并继续下一步。`,
          );
        }
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mt-2 space-y-2.5" data-testid="db-inline-chat-cards">
      {artifacts.queries.map((q) => (
        <DbQueryResultCard
          key={q.key}
          compact
          connectionId={q.connectionId}
          result={q.result}
          onOpenInConsole={(sql, cid) =>
            openDbDrawer({ tab: 'console', connectionId: cid, initialSql: sql })
          }
          onAskAiFollowUp={dispatchQuickSend}
        />
      ))}

      {artifacts.inspections.map((rep, i) => (
        <DbInspectionReportPanel
          key={`${rep.connectionId}-${rep.inspectedAtMs ?? i}`}
          report={rep}
          onRunSqlInConsole={(sql, cid) =>
            openDbDrawer({ tab: 'console', connectionId: cid, initialSql: sql })
          }
          onAskAiToFix={dispatchQuickSend}
        />
      ))}

      {artifacts.approvals.map((ap) => {
        const live = liveProposals[ap.proposalId];
        const status = doneStatus[ap.proposalId] || live?.status || 'pending';
        const isPending = status === 'pending';
        const isHigh = (live?.analysis.classification || ap.classification) === 'high_risk';
        const sql = live?.sql || ap.sql;
        const warnings = live?.analysis.warnings ?? ap.warnings;
        const explain = live?.explainPreview ?? ap.explainPreview;
        const busy = busyId === ap.proposalId;
        const connId = live?.connectionId || ap.connectionId;

        return (
          <div
            key={ap.proposalId}
            data-testid="db-inline-approval-card"
            className="space-y-2 rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: isHigh ? 'rgba(239,68,68,0.45)' : 'rgba(245,158,11,0.45)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                <ShieldAlert className={`h-3.5 w-3.5 ${isHigh ? 'text-red-500' : 'text-amber-500'}`} />
                <span>{isHigh ? '高危 SQL 写入审批' : '受控 SQL 写入审批'}</span>
                <span
                  className="rounded px-1.5 py-px font-mono text-[10px]"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                >
                  {status}
                </span>
              </div>
              <button
                type="button"
                onClick={() => openDbDrawer({ tab: 'audit', connectionId: connId || undefined })}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <ExternalLink className="h-2.5 w-2.5" />
                审计台查看
              </button>
            </div>

            {sql && (
              <pre
                className="max-h-28 overflow-auto rounded-lg border p-2 font-mono text-[11px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {sql}
              </pre>
            )}

            {warnings.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-amber-600 dark:text-amber-300">
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            )}

            {explain && (
              <details className="text-[11px]">
                <summary className="cursor-pointer font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  查看 EXPLAIN 影响评估
                </summary>
                <pre
                  className="mt-1 max-h-28 overflow-auto rounded-md p-2 font-mono text-[10.5px]"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
                >
                  {explain}
                </pre>
              </details>
            )}

            {isPending && (
              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleProposalAction(ap, false, false)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 text-[10.5px] font-medium text-red-500 hover:bg-red-500/20 disabled:opacity-45"
                >
                  <X className="h-3 w-3" />
                  拒绝
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleProposalAction(ap, true, false)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[10.5px] font-medium text-white disabled:opacity-45"
                  style={{ backgroundColor: isHigh ? '#dc2626' : '#d97706' }}
                >
                  <Check className="h-3 w-3" />
                  批准并执行一次
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleProposalAction(ap, true, true)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[10.5px] font-medium text-white hover:bg-emerald-500 disabled:opacity-45"
                >
                  <Check className="h-3 w-3" />
                  批准并继续对话
                </button>
              </div>
            )}
          </div>
        );
      })}

      {errorMsg && <div className="text-[11px] text-red-500">{errorMsg}</div>}
    </div>
  );
}
