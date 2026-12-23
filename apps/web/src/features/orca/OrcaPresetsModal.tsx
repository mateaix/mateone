import { useState } from 'react';
import { Code2, Plus, Trash2 } from 'lucide-react';
import { UiInput, UiModal, UiSelect, UiTextarea } from '../../components/ui';
import { useI18n } from '../../i18n';
import type { ReadyHarnessOption } from '../models/cliReadiness';
import { defaultPermissionForRole, type OrcaSavedTeam } from './orcaTypes';

export interface PresetWorkerDraft {
  name: string;
  role: 'implementer' | 'reviewer' | 'architect' | 'researcher' | string;
  harnessKind: string;
  permissionMode: 'default' | 'plan' | 'acceptEdits' | string;
}

export interface ParsedPresetTopology {
  leadHarness: string;
  workers: PresetWorkerDraft[];
}

export function parsePresetTopology(rawJson: string, fallbackLead = 'codex'): ParsedPresetTopology {
  try {
    const obj = JSON.parse(rawJson) as {
      leadHarness?: unknown;
      workers?: unknown;
    };
    const leadHarness =
      typeof obj.leadHarness === 'string' && obj.leadHarness.trim()
        ? obj.leadHarness.trim()
        : fallbackLead;
    const workers: PresetWorkerDraft[] = Array.isArray(obj.workers)
      ? obj.workers
          .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
          .map((w, idx) => ({
            name: typeof w.name === 'string' && w.name.trim() ? w.name.trim() : `worker-${idx + 1}`,
            role: typeof w.role === 'string' && w.role.trim() ? w.role.trim() : 'implementer',
            harnessKind:
              typeof w.harnessKind === 'string' && w.harnessKind.trim()
                ? w.harnessKind.trim()
                : fallbackLead,
            permissionMode:
              typeof w.permissionMode === 'string' && w.permissionMode.trim()
                ? w.permissionMode.trim()
                : 'default',
          }))
      : [];
    return { leadHarness, workers };
  } catch {
    return { leadHarness: fallbackLead, workers: [] };
  }
}

export function serializePresetTopology(topology: ParsedPresetTopology): string {
  return JSON.stringify(
    {
      leadHarness: topology.leadHarness,
      workers: topology.workers
        .map((w) => ({
          name: w.name.trim(),
          role: w.role,
          harnessKind: w.harnessKind,
          permissionMode: w.permissionMode,
        }))
        .filter((w) => w.name.length > 0),
    },
    null,
    2,
  );
}

export function OrcaPresetsModal({
  open,
  onClose,
  savedTeams,
  leadSelectOptions,
  harnessSelectOptions,
  defaultReadyHarness,
  onLaunchPreset,
  onDeletePreset,
  onSavePreset,
}: {
  open: boolean;
  onClose: () => void;
  savedTeams: OrcaSavedTeam[];
  leadSelectOptions: ReadyHarnessOption[];
  harnessSelectOptions: ReadyHarnessOption[];
  defaultReadyHarness: string;
  onLaunchPreset: (presetId: string) => Promise<void>;
  onDeletePreset: (presetId: string) => Promise<void>;
  onSavePreset: (name: string, topologyJson: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [presetName, setPresetName] = useState('');
  const [leadHarness, setLeadHarness] = useState(defaultReadyHarness || 'codex');
  const [workers, setWorkers] = useState<PresetWorkerDraft[]>([
    {
      name: 'backend-worker',
      role: 'implementer',
      harnessKind: defaultReadyHarness || 'codex',
      permissionMode: 'acceptEdits',
    },
    {
      name: 'reviewer-worker',
      role: 'reviewer',
      harnessKind: defaultReadyHarness || 'codex',
      permissionMode: 'plan',
    },
  ]);
  const [rawMode, setRawMode] = useState(false);
  const [rawJson, setRawJson] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggleRawMode = () => {
    setError(null);
    if (!rawMode) {
      setRawJson(serializePresetTopology({ leadHarness, workers }));
      setRawMode(true);
    } else {
      const parsed = parsePresetTopology(rawJson, defaultReadyHarness || 'codex');
      setLeadHarness(parsed.leadHarness);
      setWorkers(parsed.workers);
      setRawMode(false);
    }
  };

  const handleSave = async () => {
    if (!presetName.trim()) return;
    setError(null);
    let topologyJson = '';
    if (rawMode) {
      try {
        const parsed = JSON.parse(rawJson) as unknown;
        if (!parsed || typeof parsed !== 'object') throw new Error('invalid');
        topologyJson = JSON.stringify(parsed, null, 2);
      } catch {
        setError(t('orca.presetInvalidJson'));
        return;
      }
    } else {
      topologyJson = serializePresetTopology({ leadHarness, workers });
    }
    setSaving(true);
    try {
      await onSavePreset(presetName.trim(), topologyJson);
      setPresetName('');
      setError(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <UiModal open={open} onClose={onClose} size="lg" title={t('orca.presetsTitle')}>
      <div className="space-y-4 text-xs">
        {savedTeams.length > 0 && (
          <div className="space-y-2">
            {savedTeams.map((p) => {
              const meta = parsePresetTopology(p.topologyJson, defaultReadyHarness || 'codex');
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{p.name}</div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      Lead: {meta.leadHarness} ·{' '}
                      {t('orca.presetWorkerCount', { count: meta.workers.length })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void onLaunchPreset(p.id)}
                      className="h-7 cursor-pointer rounded-full px-3 text-[11px] font-medium"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      {t('orca.launchPreset')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeletePreset(p.id)}
                      className="cursor-pointer rounded p-1 text-[var(--mo-fg-muted)] hover:bg-red-500/10 hover:text-red-500"
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div
          className="space-y-3 border-t pt-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <UiInput
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder={t('orca.presetNamePlaceholder')}
              className="flex-1"
            />
            <button
              type="button"
              data-testid="orca-preset-raw-toggle"
              onClick={toggleRawMode}
              className="mo-hover inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px]"
              style={{
                borderColor: rawMode ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                backgroundColor: rawMode ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>{t('orca.presetRawJsonToggle')}</span>
            </button>
          </div>

          {rawMode ? (
            <UiTextarea
              rows={6}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              className="font-mono text-[11px]"
            />
          ) : (
            <div className="space-y-2.5" data-testid="orca-preset-visual-editor">
              <label className="block space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('orca.presetLeadLabel')}
                </span>
                <UiSelect
                  variant="field"
                  ariaLabel="Preset Lead Harness"
                  value={leadHarness}
                  onChange={setLeadHarness}
                  options={leadSelectOptions}
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('orca.presetWorkersLabel')}
                  </span>
                  <button
                    type="button"
                    data-testid="orca-preset-add-worker"
                    onClick={() =>
                      setWorkers((prev) => [
                        ...prev,
                        {
                          name: `worker-${prev.length + 1}`,
                          role: 'implementer',
                          harnessKind: defaultReadyHarness || 'codex',
                          permissionMode: 'default',
                        },
                      ])
                    }
                    className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    <Plus className="h-3 w-3" />
                    <span>{t('orca.presetAddWorker')}</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {workers.map((w, idx) => (
                    <div
                      key={idx}
                      className="space-y-2 rounded-xl border p-2.5"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <UiInput
                          value={w.name}
                          onChange={(e) =>
                            setWorkers((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                            )
                          }
                          placeholder="worker-name"
                          className="flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => setWorkers((prev) => prev.filter((_, i) => i !== idx))}
                          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--mo-fg-muted)] hover:bg-red-500/10 hover:text-red-500"
                          aria-label={`Remove worker ${idx + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-[1fr_1.6fr_1fr]">
                        <UiSelect
                          variant="field"
                          ariaLabel={`Worker ${idx + 1} Role`}
                          value={w.role}
                          onChange={(role) =>
                            setWorkers((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, role, permissionMode: defaultPermissionForRole(role) }
                                  : row,
                              ),
                            )
                          }
                          options={[
                            { value: 'implementer', label: 'implementer' },
                            { value: 'reviewer', label: 'reviewer' },
                            { value: 'architect', label: 'architect' },
                            { value: 'researcher', label: 'researcher' },
                          ]}
                        />
                        <UiSelect
                          variant="field"
                          ariaLabel={`Worker ${idx + 1} Harness`}
                          value={w.harnessKind}
                          onChange={(harnessKind) =>
                            setWorkers((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, harnessKind } : row)),
                            )
                          }
                          options={harnessSelectOptions}
                        />
                        <UiSelect
                          variant="field"
                          ariaLabel={`Worker ${idx + 1} Permission`}
                          value={w.permissionMode}
                          onChange={(permissionMode) =>
                            setWorkers((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, permissionMode } : row)),
                            )
                          }
                          options={[
                            { value: 'default', label: 'default' },
                            { value: 'plan', label: 'plan' },
                            { value: 'acceptEdits', label: 'acceptEdits' },
                          ]}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {error && <div className="text-[11px] text-red-500">{error}</div>}

          <button
            type="button"
            disabled={saving || !presetName.trim()}
            onClick={() => void handleSave()}
            className="h-8 cursor-pointer rounded-full px-4 text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {t('orca.savePreset')}
          </button>
        </div>
      </div>
    </UiModal>
  );
}
