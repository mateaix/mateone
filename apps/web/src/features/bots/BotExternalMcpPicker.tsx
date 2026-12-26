import { useI18n } from '../../i18n';

export interface ExternalMcpOption {
  id: string;
  name: string;
  transport: string;
  endpointOrCommand: string;
  enabled: boolean;
  lastProbeStatus?: 'connected' | 'error' | null;
  cachedTools?: Array<{ name: string }>;
}

function isSelfGateway(s: ExternalMcpOption): boolean {
  return (
    /rust mcp gateway/i.test(s.name) ||
    /127\.0\.0\.1:8084|localhost:8084/i.test(s.endpointOrCommand)
  );
}

export function BotExternalMcpPicker({
  servers,
  selectedIds,
  onToggle,
}: {
  servers: readonly ExternalMcpOption[];
  selectedIds: readonly string[];
  onToggle: (id: string) => void;
}) {
  const { t } = useI18n();
  const externals = servers.filter((s) => s.enabled !== false && !isSelfGateway(s));
  if (externals.length === 0) return null;

  return (
    <div data-testid="bot-drawer-external-mcp-section" className="space-y-1.5">
      <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
        {t('bots.drawer.externalMcpLabel')}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {externals.map((srv) => {
          const checked = selectedIds.includes(srv.id) || selectedIds.includes(srv.name);
          const toolCount = srv.cachedTools?.length ?? 0;
          const dotColor =
            srv.lastProbeStatus === 'connected'
              ? 'bg-emerald-500'
              : srv.lastProbeStatus === 'error'
                ? 'bg-red-500'
                : 'bg-zinc-400/70';
          return (
            <button
              key={srv.id}
              type="button"
              data-testid={`bot-external-mcp-${srv.id}`}
              title={`${srv.transport} · ${srv.endpointOrCommand}`}
              onClick={() => onToggle(srv.id)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors"
              style={{
                backgroundColor: checked ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                color: checked ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                borderColor: checked ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
              }}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
              <span>{srv.name}</span>
              {toolCount > 0 && <span className="opacity-70">{toolCount}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
