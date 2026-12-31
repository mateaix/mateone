import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Search,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { probeLocalServices } from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiInput, UiModal, UiSegmentedControl, UiTextarea } from '../../components/ui';
import { CompanionAvatar } from '../bots/CompanionAvatar';
import { normalizeBotProfile, type RawBotProfile } from '../bots/companionTypes';
import { pickDefaultReadyHarness } from '../models/cliReadiness';
import { readLocalCliPrefs } from '../models/modelPrefs';
import { AppIconBadge } from './AppIconBadge';
import {
  buildCompanionPayloadFromApps,
  getAppDisplayName,
  mergeAppsIntoCompanionPayload,
  resolveScenarioApps,
  type ScenarioAppDef,
} from './appsCatalog';
import { recordRecentAppUse } from './appsStore';

export function EquipCompanionModal({
  open,
  apps,
  initialMode = 'create',
  onClose,
  onStartCompanionChat,
}: {
  open: boolean;
  apps: ScenarioAppDef[];
  initialMode?: 'create' | 'equip';
  onClose: () => void;
  onStartCompanionChat?: (bot: SidebarBotSummary, initialPrompt?: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [mode, setMode] = useState<'create' | 'equip'>(initialMode);
  const [bots, setBots] = useState<RawBotProfile[]>([]);
  const [loadingBots, setLoadingBots] = useState(false);
  const [defaultHarness, setDefaultHarness] = useState('codex');
  const [customName, setCustomName] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [botSearch, setBotSearch] = useState('');
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedBot, setCompletedBot] = useState<RawBotProfile | null>(null);

  const suggestedName = useMemo(() => {
    if (apps.length === 0) return '';
    if (apps.length === 1) {
      return isZh ? `${apps[0].nameZh}伙伴` : `${apps[0].nameEn} Assistant`;
    }
    return isZh ? `${apps[0].nameZh}组合伙伴` : `${apps[0].nameEn} Combo`;
  }, [apps, isZh]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setCustomName(suggestedName);
    setCustomNote('');
    setBotSearch('');
    setSelectedBotId(null);
    setError(null);
    setCompletedBot(null);
    setLoadingBots(true);

    void Promise.all([
      apiRequest<RawBotProfile[]>('/api/v1/bots').catch(() => [] as RawBotProfile[]),
      probeLocalServices()
        .then((res) => pickDefaultReadyHarness(res.harnesses ?? [], readLocalCliPrefs(), 'codex'))
        .catch(() => 'codex'),
    ])
      .then(([botList, harness]) => {
        const list = Array.isArray(botList) ? botList : [];
        setBots(list);
        setDefaultHarness(harness);
        if (list.length > 0) {
          setSelectedBotId((prev) => prev ?? list[0].id);
        }
      })
      .finally(() => setLoadingBots(false));
  }, [open, initialMode, suggestedName]);

  const filteredBots = useMemo(() => {
    const q = botSearch.trim().toLowerCase();
    if (!q) return bots;
    return bots.filter((b) => {
      const norm = normalizeBotProfile(b);
      return (
        norm.name.toLowerCase().includes(q) ||
        (norm.rolePrompt ?? '').toLowerCase().includes(q)
      );
    });
  }, [bots, botSearch]);

  const toSidebarSummary = (raw: RawBotProfile): SidebarBotSummary => ({
    id: raw.id,
    name: raw.name,
    rolePrompt: raw.rolePrompt ?? null,
    systemInstructions: raw.systemInstructions ?? null,
    systemPrompt: raw.systemPrompt ?? null,
    defaultHarness: raw.defaultHarness,
    defaultModel: raw.defaultModel ?? null,
    avatarEmoji: raw.avatarEmoji ?? null,
    avatarJson: raw.avatarJson ?? null,
    skillsJson: raw.skillsJson ?? null,
    toolsJson: raw.toolsJson ?? null,
    updatedAt: raw.updatedAt ?? Date.now(),
  });

  const handleCreate = async (openChatAfter: boolean) => {
    if (apps.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = buildCompanionPayloadFromApps({
        apps,
        name: customName,
        customNote,
        defaultHarness,
        existingBotNames: bots.map((b) => b.name),
        isZh,
      });
      const created = await apiRequest<RawBotProfile>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      recordRecentAppUse(apps.map((a) => a.id));
      window.dispatchEvent(new Event('mateone:bots-updated'));
      if (openChatAfter && onStartCompanionChat) {
        onClose();
        onStartCompanionChat(toSidebarSummary(created));
      } else {
        setCompletedBot(created);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleEquip = async () => {
    if (apps.length === 0 || !selectedBotId || saving) return;
    const target = bots.find((b) => b.id === selectedBotId);
    if (!target) return;
    setSaving(true);
    setError(null);
    try {
      const payload = mergeAppsIntoCompanionPayload(target, apps, isZh);
      const updated = await apiRequest<RawBotProfile>(
        `/api/v1/bots/${encodeURIComponent(target.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      );
      recordRecentAppUse(apps.map((a) => a.id));
      window.dispatchEvent(new Event('mateone:bots-updated'));
      setCompletedBot(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (!open || apps.length === 0) return null;

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('apps.equip.title')}
      subtitle={t('apps.equip.subtitle')}
      size="lg"
    >
      <div className="space-y-4">
        {/* Selected Apps Pill Strip */}
        <div className="flex flex-wrap gap-1.5">
          {apps.map((app) => (
            <span
              key={app.id}
              className="inline-flex items-center gap-1.5 rounded-full border py-1 pl-1.5 pr-2.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <AppIconBadge icon={app.icon} color={app.color} size="xs" />
              <span>{getAppDisplayName(app, isZh)}</span>
            </span>
          ))}
        </div>

        {completedBot ? (
          <div
            data-testid="apps-equip-success"
            className="space-y-4 rounded-2xl border p-5 text-center"
            style={{
              backgroundColor: 'var(--mo-tone-success-bg)',
              borderColor: 'var(--mo-tone-success-border)',
            }}
          >
            <CheckCircle2 className="mx-auto h-8 w-8" style={{ color: 'var(--mo-tone-success-icon)' }} />
            <div className="space-y-1">
              <div className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {mode === 'create'
                  ? t('apps.equip.createdSuccess', { name: completedBot.name })
                  : t('apps.equip.equippedSuccess', { name: completedBot.name })}
              </div>
              <p className="text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('apps.equip.successHint')}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="mo-hover h-9 cursor-pointer rounded-full border px-4 text-xs font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {t('common.done')}
              </button>
              {onStartCompanionChat && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartCompanionChat(toSidebarSummary(completedBot));
                  }}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>{t('apps.equip.chatNow')}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <UiSegmentedControl
              value={mode}
              onChange={(v) => {
                setMode(v);
                setError(null);
              }}
              options={[
                { id: 'create', label: t('apps.equip.tabCreate') },
                { id: 'equip', label: t('apps.equip.tabEquip') },
              ]}
            />

            {error && (
              <div
                className="rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--mo-tone-danger-bg)',
                  borderColor: 'var(--mo-tone-danger-border)',
                  color: 'var(--mo-tone-danger-fg)',
                }}
              >
                {error}
              </div>
            )}

            {mode === 'create' ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('apps.equip.nameLabel')}
                  </label>
                  <UiInput
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder={suggestedName}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('apps.equip.noteLabel')}
                  </label>
                  <UiTextarea
                    rows={3}
                    value={customNote}
                    onChange={(e) => setCustomNote(e.target.value)}
                    placeholder={t('apps.equip.notePlaceholder')}
                  />
                </div>
                <div
                  className="flex flex-wrap items-center justify-end gap-2 border-t pt-4"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleCreate(false)}
                    className="mo-hover inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-medium disabled:opacity-50"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
                    <span>{t('apps.equip.createOnly')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleCreate(true)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    <span>{t('apps.equip.createAndChat')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  />
                  <UiInput
                    value={botSearch}
                    onChange={(e) => setBotSearch(e.target.value)}
                    placeholder={t('apps.equip.searchBots')}
                    className="pl-8"
                  />
                </div>

                {loadingBots ? (
                  <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    <span>{t('common.loading')}</span>
                  </div>
                ) : filteredBots.length === 0 ? (
                  <div
                    className="rounded-xl border p-6 text-center text-xs"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    {t('apps.equip.noBots')}
                  </div>
                ) : (
                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {filteredBots.map((raw) => {
                      const norm = normalizeBotProfile(raw);
                      const selected = selectedBotId === raw.id;
                      const equipped = resolveScenarioApps(norm.capabilities.equippedAppIds ?? []);
                      return (
                        <button
                          key={raw.id}
                          type="button"
                          onClick={() => setSelectedBotId(raw.id)}
                          className="mo-hover flex w-full cursor-pointer items-center gap-3 rounded-xl border p-2.5 text-left transition-colors"
                          style={{
                            backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                            borderColor: selected ? 'var(--mo-fg-primary)' : 'var(--mo-border-default)',
                          }}
                        >
                          <CompanionAvatar
                            emoji={norm.avatar.emoji}
                            color={norm.avatar.color}
                            name={norm.name}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                              {norm.name}
                            </div>
                            <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              {norm.rolePrompt || norm.defaultHarness}
                            </div>
                            {equipped.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {equipped.slice(0, 3).map((ea) => (
                                  <span
                                    key={ea.id}
                                    className="inline-flex items-center gap-1 rounded-full py-0.5 pl-1 pr-1.5 text-[10px]"
                                    style={{
                                      backgroundColor: 'var(--mo-pill-bg)',
                                      color: 'var(--mo-fg-secondary)',
                                    }}
                                  >
                                    <AppIconBadge icon={ea.icon} color={ea.color} size="xs" />
                                    <span>{getAppDisplayName(ea, isZh)}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          {selected && (
                            <span
                              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: 'var(--mo-send-bg)',
                                color: 'var(--mo-send-fg)',
                              }}
                            >
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div
                  className="flex flex-wrap items-center justify-end gap-2 border-t pt-4"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <button
                    type="button"
                    disabled={saving || !selectedBotId}
                    onClick={() => void handleEquip()}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    <span>{t('apps.equip.confirmEquip')}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </UiModal>
  );
}
