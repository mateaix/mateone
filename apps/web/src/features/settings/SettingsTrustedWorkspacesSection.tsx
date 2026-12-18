import { useEffect, useState } from 'react';
import { FolderCheck, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiButton, UiInput } from '../../components/ui';
import {
  clearAllTrustedWorkspaces,
  listTrustedWorkspaces,
  readWorkspaceTrustEnabled,
  revokeWorkspaceTrust,
  setWorkspaceTrustEnabled,
  trustWorkspace,
  type TrustedWorkspaceRecord,
} from '../workspace/workspaceTrust';

export function SettingsTrustedWorkspacesSection() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState<boolean>(() => readWorkspaceTrustEnabled());
  const [items, setItems] = useState<TrustedWorkspaceRecord[]>(() => listTrustedWorkspaces());
  const [draftPath, setDraftPath] = useState('');

  useEffect(() => {
    const sync = () => {
      setEnabled(readWorkspaceTrustEnabled());
      setItems(listTrustedWorkspaces());
    };
    window.addEventListener('mateone:workspace-trust-changed', sync);
    return () => window.removeEventListener('mateone:workspace-trust-changed', sync);
  }, []);

  const handleAdd = () => {
    const clean = draftPath.trim();
    if (!clean) return;
    setItems(trustWorkspace(clean));
    setDraftPath('');
  };

  return (
    <section
      data-testid="settings-trusted-workspaces"
      className="space-y-4 rounded-xl border p-5"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
          <div>
            <h2 className="text-sm font-medium">{t('settings.trust.title')}</h2>
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('settings.trust.desc')}
            </p>
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
          <input
            type="checkbox"
            data-testid="settings-trust-toggle"
            checked={enabled}
            onChange={(e) => {
              const next = e.target.checked;
              setWorkspaceTrustEnabled(next);
              setEnabled(next);
            }}
          />
          <span>{t('settings.trust.enablePrompt')}</span>
        </label>
      </div>

      <div className="flex gap-2">
        <UiInput
          value={draftPath}
          onChange={(e) => setDraftPath(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          placeholder="/path/to/workspace"
          className="font-mono text-xs"
        />
        <UiButton variant="secondary" size="sm" disabled={!draftPath.trim()} onClick={handleAdd}>
          <Plus className="h-3.5 w-3.5" />
          <span>{t('settings.trust.addBtn')}</span>
        </UiButton>
      </div>

      {items.length === 0 ? (
        <div
          className="rounded-lg border px-3 py-3 text-center text-xs"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          {t('settings.trust.empty')}
        </div>
      ) : (
        <div className="space-y-1.5">
          {items.map((rec) => (
            <div
              key={rec.path}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              <span className="flex min-w-0 items-center gap-2 font-mono">
                <FolderCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span className="truncate">{rec.path}</span>
              </span>
              <button
                type="button"
                onClick={() => setItems(revokeWorkspaceTrust(rec.path))}
                title={t('settings.trust.revoke')}
                className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                clearAllTrustedWorkspaces();
                setItems([]);
              }}
              className="cursor-pointer text-[11px] text-red-400 hover:underline"
            >
              {t('settings.trust.revokeAll')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
