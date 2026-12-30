import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Play, Sparkles } from 'lucide-react';
import {
  memoryApi,
  type HybridRetrieveResponse,
  type MemoryEntry,
} from '../../lib/localMemoryStore';

interface MemoryRetrievePanelProps {
  entries: MemoryEntry[];
  onOpenNote: (id: string) => void;
  onAttachContext?: (contextText: string) => void;
}

export function MemoryRetrievePanel({
  entries,
  onOpenNote,
  onAttachContext,
}: MemoryRetrievePanelProps) {
  const [query, setQuery] = useState('');
  const [seedId, setSeedId] = useState('');
  const [budgetBytes, setBudgetBytes] = useState(8192);
  const [mmrLambda, setMmrLambda] = useState(0.7);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<HybridRetrieveResponse | null>(null);
  const reqSeqRef = useRef(0);
  const bootedRef = useRef(false);

  const runRetrieve = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    try {
      const res = await memoryApi.retrieve({
        query: query.trim(),
        seedIds: seedId ? [seedId] : [],
        budgetBytes,
        mmrLambda,
        limit: 12,
      });
      if (seq === reqSeqRef.current) {
        setResult(res);
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [query, seedId, budgetBytes, mmrLambda]);

  useEffect(() => {
    if (entries.length === 0) return;
    if (!bootedRef.current) {
      bootedRef.current = true;
      void runRetrieve();
      return;
    }
    const timer = window.setTimeout(() => {
      void runRetrieve();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [entries.length, seedId, budgetBytes, mmrLambda, runRetrieve]);

  const pct = result
    ? Math.min(100, Math.round((result.usedBytes / Math.max(1, result.budgetBytes)) * 100))
    : 0;

  return (
    <div className="space-y-4">
      <div
        className="rounded-2xl border p-4 space-y-3"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void runRetrieve();
            }}
            placeholder="输入问题或关键词（如：502、postgres、慢 SQL、SSH）..."
            className="h-9 min-w-[220px] flex-1 rounded-lg border px-3 text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <select
            value={seedId}
            onChange={(e) => setSeedId(e.target.value)}
            className="h-9 max-w-[220px] rounded-lg border px-2.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <option value="">PPR 种子：自动取 Top-1</option>
            {entries
              .filter((e) => e.status !== 'archived' && e.status !== 'superseded')
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.entityRef ? `${e.entityRef} · ` : ''}
                  {e.title}
                </option>
              ))}
          </select>
          <button
            type="button"
            onClick={() => void runRetrieve()}
            disabled={loading}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>执行四路检索</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
          <label
            className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          >
            <span style={{ color: 'var(--mo-fg-muted)' }}>上下文预算</span>
            <input
              type="range"
              min={4096}
              max={12288}
              step={2048}
              value={budgetBytes}
              onChange={(e) => setBudgetBytes(Number(e.target.value))}
              className="w-32 accent-[var(--mo-accent-primary)]"
            />
            <span className="font-mono tabular-nums">{Math.round(budgetBytes / 1024)} KB</span>
          </label>
          <label
            className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          >
            <span style={{ color: 'var(--mo-fg-muted)' }}>MMR 去重 λ</span>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={mmrLambda}
              onChange={(e) => setMmrLambda(Number(e.target.value))}
              className="w-32 accent-[var(--mo-accent-primary)]"
            />
            <span className="font-mono tabular-nums">{mmrLambda.toFixed(2)}</span>
          </label>
        </div>
      </div>

      {result && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                候选重排结果（{result.hits.length} 条）
              </span>
              <span className="tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                L1 全文 {result.packedL1Count} · L0 索引 {result.packedL0Count} · 裁剪 {result.droppedCount}
              </span>
            </div>
            {result.hits.length === 0 ? (
              <div
                className="rounded-xl border p-6 text-center text-xs"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                没有匹配的知识条目，换个关键词或先同步 SSH / 数据库档案。
              </div>
            ) : (
              result.hits.map((h, i) => (
                <button
                  key={h.entry.id}
                  type="button"
                  onClick={() => onOpenNote(h.entry.id)}
                  className="mo-hover w-full cursor-pointer space-y-1.5 rounded-xl border p-3 text-left text-xs"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono opacity-60">#{i + 1}</span>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px]"
                        style={
                          h.tier === 'L1'
                            ? {
                                backgroundColor: 'color-mix(in srgb, var(--mo-accent-primary) 14%, transparent)',
                                color: 'var(--mo-accent-primary)',
                              }
                            : h.tier === 'L0'
                              ? {
                                  backgroundColor: 'var(--mo-diff-badge-add-bg)',
                                  color: 'var(--mo-diff-badge-add-fg)',
                                }
                              : {
                                  backgroundColor: 'var(--mo-bg-canvas)',
                                  color: 'var(--mo-fg-muted)',
                                }
                        }
                      >
                        {h.tier}
                      </span>
                      <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                        {h.entry.title}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono font-semibold tabular-nums">
                      {h.totalScore.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span>BM25 {h.bm25Score.toFixed(2)}</span>
                    <span>语义 {h.semanticScore.toFixed(2)}</span>
                    <span>PPR {h.pprScore.toFixed(2)}</span>
                    <span>ACT-R {h.actrActivation.toFixed(2)}</span>
                    <span>效用 {h.betaUtility.toFixed(2)}</span>
                  </div>
                </button>
              ))
            )}
          </div>

          <div
            className="flex flex-col space-y-2.5 rounded-2xl border p-3.5 lg:col-span-5"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">装箱上下文预览</span>
              <span className="font-mono tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                {result.usedBytes} / {result.budgetBytes} B ({pct}%)
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full border"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <div
                className="h-full transition-all duration-200"
                style={{ width: `${pct}%`, backgroundColor: 'var(--mo-accent-primary)' }}
              />
            </div>
            <pre
              className="max-h-80 flex-1 overflow-auto whitespace-pre-wrap rounded-xl border p-3 font-mono text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {result.contextMarkdown || '（无内容）'}
            </pre>
            {onAttachContext && result.contextMarkdown && (
              <button
                type="button"
                onClick={() => onAttachContext(result.contextMarkdown)}
                className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>带此知识上下文进入会话</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
