import type { ProviderSessionSummary } from './ProviderTasksModal';
import type {
  CustomProviderView,
  ModelDescriptor,
  ProviderDescriptor,
} from './types';

export function ToggleSwitch({
  checked,
  disabled = false,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        backgroundColor: checked ? '#2563eb' : 'var(--mo-border-default)',
      }}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

export interface UnifiedProviderEntry {
  key: string;
  kind: 'personal' | 'builtin' | 'custom' | 'shared';
  title: string;
  subtitle: string;
  badgeText?: string;
  brand: string;
  protocol: string;
  baseUrl: string;
  docsUrl?: string | null;
  isLocal: boolean;
  connected: boolean;
  supportsFastMode: boolean;
  supportsSubscription: boolean;
  shareEnabled: boolean;
  models: ModelDescriptor[];
  builtin?: ProviderDescriptor;
  custom?: CustomProviderView;
  runtimes?: Record<string, string>;
}

export interface InboxGroupedResponse {
  inbox?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
  working?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
  snoozed?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
  archived?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
}

export function flattenSessions(res: InboxGroupedResponse): ProviderSessionSummary[] {
  const out: ProviderSessionSummary[] = [];
  const pushGroup = (
    items: Array<{ session: ProviderSessionSummary; inboxSection?: string }> | undefined,
    fallbackSection: string,
  ) => {
    for (const item of items ?? []) {
      if (!item?.session) continue;
      out.push({
        id: item.session.id,
        title: item.session.title,
        harnessKind: item.session.harnessKind,
        modelId: item.session.modelId,
        status: item.session.status,
        updatedAt: item.session.updatedAt,
        inboxSection: item.inboxSection || fallbackSection,
      });
    }
  };
  pushGroup(res.working, 'working');
  pushGroup(res.inbox, 'inbox');
  pushGroup(res.snoozed, 'snoozed');
  pushGroup(res.archived, 'archived');
  return out;
}
