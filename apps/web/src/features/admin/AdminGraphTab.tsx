import { Network, Plus } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiButton, UiEmptyState } from '../../components/ui';
import type { MemoryEdge, MemoryNode } from './adminTypes';

export function AdminGraphTab({
  graphNodes,
  graphEdges,
  onOpenEdgeModal,
}: {
  graphNodes: MemoryNode[];
  graphEdges: MemoryEdge[];
  isZh?: boolean;
  t?: (key: string) => string;
  onOpenEdgeModal: () => void;
}) {
  const { t } = useI18n();
  const safeNodes = Array.isArray(graphNodes) ? graphNodes : [];
  const safeEdges = Array.isArray(graphEdges) ? graphEdges : [];
  return (
    <section
      className="space-y-4 rounded-2xl border p-5"
      style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Network className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>
              {t('admin.graphTitle')} ({safeNodes.length} {t('admin.graphNodesUnit')} · {safeEdges.length}{' '}
              {t('admin.graphEdgesUnit')})
            </span>
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('admin.graphDesc')}
          </p>
        </div>
        <UiButton variant="secondary" size="sm" onClick={onOpenEdgeModal}>
          <Plus className="h-3.5 w-3.5" />
          <span>{t('admin.linkGraphBtn')}</span>
        </UiButton>
      </div>

      {safeNodes.length === 0 ? (
        <UiEmptyState
          icon={<Network className="h-6 w-6" />}
          title={t('admin.emptyGraphTitle')}
          description={t('admin.emptyGraphDesc')}
          action={
            <UiButton variant="primary" size="sm" onClick={onOpenEdgeModal}>
              <Plus className="h-3.5 w-3.5" />
              <span>{t('admin.linkGraphBtn')}</span>
            </UiButton>
          }
        />
      ) : (
        <div
          className="overflow-x-auto rounded-xl border p-3"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <svg viewBox="0 0 640 260" className="min-w-[520px] w-full">
            {safeEdges.map((edge) => {
              const sIdx = safeNodes.findIndex((n) => n.id === edge.sourceMemoryId);
              const tIdx = safeNodes.findIndex((n) => n.id === edge.targetMemoryId);
              if (sIdx < 0 || tIdx < 0) return null;
              const sx = 65 + (sIdx % 4) * 145;
              const sy = 40 + Math.floor(sIdx / 4) * 75;
              const tx = 65 + (tIdx % 4) * 145;
              const ty = 40 + Math.floor(tIdx / 4) * 75;
              return (
                <line
                  key={edge.id}
                  x1={sx + 58}
                  y1={sy + 15}
                  x2={tx + 58}
                  y2={ty + 15}
                  stroke="var(--mo-accent-primary)"
                  strokeWidth={1.5}
                  strokeDasharray="4 2"
                />
              );
            })}
            {graphNodes.slice(0, 12).map((node, idx) => {
              const x = 65 + (idx % 4) * 145;
              const y = 40 + Math.floor(idx / 4) * 75;
              return (
                <g key={node.id} transform={`translate(${x}, ${y})`}>
                  <rect
                    width={116}
                    height={30}
                    rx={8}
                    fill="var(--mo-composer-bg)"
                    stroke="var(--mo-border-default)"
                  />
                  <text x={8} y={13} fill="var(--mo-fg-primary)" fontSize="9.5" fontWeight="600">
                    {node.title.slice(0, 17)}
                  </text>
                  <text x={8} y={24} fill="var(--mo-fg-muted)" fontSize="8">
                    {node.scope} · {node.id.slice(0, 8)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
}
