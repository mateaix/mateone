import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight, Folder } from 'lucide-react';
import type { SidebarProjectBucket } from './sidebarTaskGrouping';

export function SidebarGroupedSessionsList<T extends { session: { id: string } }>({
  buckets,
  collapsedProjects,
  onToggleCollapse,
  renderRow,
}: {
  buckets: SidebarProjectBucket<T>[];
  collapsedProjects: ReadonlySet<string>;
  onToggleCollapse: (projectKey: string) => void;
  renderRow: (item: T) => ReactNode;
}) {
  return (
    <div className="space-y-1.5" data-testid="sidebar-project-groups">
      {buckets.map((bucket) => {
        const collapsed = collapsedProjects.has(bucket.key);
        return (
          <div key={bucket.key} className="space-y-0.5">
            <button
              type="button"
              onClick={() => onToggleCollapse(bucket.key)}
              title={bucket.key === '__default__' ? bucket.label : bucket.key}
              className="mo-hover flex h-6 w-full cursor-pointer items-center justify-between rounded-lg px-2 text-[11px] font-medium"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {collapsed ? (
                  <ChevronRight className="h-3 w-3 shrink-0" />
                ) : (
                  <ChevronDown className="h-3 w-3 shrink-0" />
                )}
                <Folder className="h-3 w-3 shrink-0 opacity-75" />
                <span className="truncate">{bucket.label}</span>
              </span>
              <span className="ml-1 shrink-0 text-[10px] opacity-65 tabular-nums">
                {bucket.items.length}
              </span>
            </button>
            {!collapsed && (
              <div className="space-y-0.5">{bucket.items.map((item) => renderRow(item))}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
