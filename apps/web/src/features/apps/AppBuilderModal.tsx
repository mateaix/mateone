import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Bot,
  ChevronDown,
  ChevronRight,
  Loader2,
  Play,
  Save,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiInput, UiModal, UiTextarea } from '../../components/ui';
import {
  draftToScenarioAppInput,
  generateAppDraftConversationally,
  scenarioAppToDraft,
  type AppBuilderTurn,
  type CustomAppDraft,
} from './appBuilderDraft';
import { AppCapabilitiesPicker } from './AppCapabilitiesPicker';
import { AppIconBadge, getAppIconTheme, type JewelColorId } from './AppIconBadge';
import { AppIconLibraryPicker } from './AppIconLibraryPicker';
import {
  APP_CATEGORY_ORDER,
  APP_COLOR_BY_ICON,
  type AppCategoryId,
  type AppIconKey,
  type ScenarioAppDef,
} from './appsCatalog';
import { saveCustomApp } from './appsStore';

const INSPIRATIONS_ZH = [
  '法务合同风险审查',
  '小红书爆款图文策划',
  '每周工作周报整理',
  '英文商务邮件润色',
];
const INSPIRATIONS_EN = [
  'Contract risk review',
  'Social media carousel planner',
  'Weekly status digest writer',
  'Executive email polisher',
];

const REFINE_CHIPS_ZH = ['表达更精炼去 AI 味', '增加验收自检清单', '换个蓝色 3D 图标', '用表格输出对比结论'];
const REFINE_CHIPS_EN = ['Keep output concise', 'Add verification checklist', 'Switch to blue 3D icon', 'Use comparison tables'];

export function AppBuilderModal({
  open,
  initialPrompt = '',
  editingApp = null,
  forkFromApp = null,
  onClose,
  onSaved,
}: {
  open: boolean;
  initialPrompt?: string;
  editingApp?: ScenarioAppDef | null;
  forkFromApp?: ScenarioAppDef | null;
  onClose: () => void;
  onSaved: (app: ScenarioAppDef, action: 'save' | 'use' | 'equip') => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [turns, setTurns] = useState<AppBuilderTurn[]>([]);
  const [draft, setDraft] = useState<CustomAppDraft | null>(null);
  const [input, setInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [sourceBadge, setSourceBadge] = useState<'ai' | 'fallback' | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [hasCustomColor, setHasCustomColor] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const autoPromptRanRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const sendMessage = async (rawPrompt: string, seedDraft?: CustomAppDraft | null, seedTurns?: AppBuilderTurn[]) => {
    const prompt = rawPrompt.trim();
    if (!prompt || generating) return;
    setError(null);
    setInput('');

    const userTurn: AppBuilderTurn = {
      id: `u_${Date.now().toString(36)}`,
      role: 'user',
      text: prompt,
      createdAt: Date.now(),
    };
    const nextHistory = [...(seedTurns ?? turns), userTurn];
    setTurns(nextHistory);
    setGenerating(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await generateAppDraftConversationally({
        prompt,
        history: nextHistory,
        currentDraft: seedDraft !== undefined ? seedDraft : draft,
        isZh,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setDraft(res.draft);
      setSourceBadge(res.source);
      setTurns((prev) => [
        ...prev,
        {
          id: `a_${Date.now().toString(36)}`,
          role: 'assistant',
          text: res.assistantReply,
          createdAt: Date.now(),
        },
      ]);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setGenerating(false);
      }
    }
  };

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      autoPromptRanRef.current = false;
      return;
    }

    setError(null);
    setSourceBadge(null);
    setManualOpen(false);
    setHasCustomColor(Boolean(editingApp || forkFromApp));
    setInput('');

    if (editingApp) {
      const seeded = scenarioAppToDraft(editingApp, isZh, false);
      setDraft(seeded);
      setTurns([
        {
          id: 'sys-edit',
          role: 'assistant',
          text: t('apps.builder.editGreeting', { name: seeded.name }),
          createdAt: Date.now(),
        },
      ]);
      autoPromptRanRef.current = true;
    } else if (forkFromApp) {
      const seeded = scenarioAppToDraft(forkFromApp, isZh, true);
      setDraft(seeded);
      setTurns([
        {
          id: 'sys-fork',
          role: 'assistant',
          text: t('apps.builder.forkGreeting', { name: isZh ? forkFromApp.nameZh : forkFromApp.nameEn }),
          createdAt: Date.now(),
        },
      ]);
      autoPromptRanRef.current = true;
    } else {
      setDraft(null);
      setTurns([]);
      autoPromptRanRef.current = false;
      const trimmed = initialPrompt.trim();
      if (trimmed) {
        autoPromptRanRef.current = true;
        void sendMessage(trimmed, null, []);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingApp?.id, forkFromApp?.id, initialPrompt]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, generating]);

  const handleSave = (action: 'save' | 'use' | 'equip') => {
    if (!draft) return;
    const saved = saveCustomApp(draftToScenarioAppInput(draft));
    onClose();
    onSaved(saved, action);
  };

  const handlePickIcon = (icon: AppIconKey) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            icon,
            color: hasCustomColor ? prev.color : APP_COLOR_BY_ICON[icon],
          }
        : prev,
    );
  };

  const handlePickColor = (color: JewelColorId) => {
    setHasCustomColor(true);
    setDraft((prev) => (prev ? { ...prev, color } : prev));
  };

  const theme = draft ? getAppIconTheme(draft.icon, draft.color) : getAppIconTheme('compass');
  const editableCategories = APP_CATEGORY_ORDER.filter(
    (c): c is Exclude<AppCategoryId, 'all'> => c !== 'all',
  );
  const inspirations = isZh ? INSPIRATIONS_ZH : INSPIRATIONS_EN;
  const refineChips = isZh ? REFINE_CHIPS_ZH : REFINE_CHIPS_EN;

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={editingApp ? t('apps.builder.titleEdit') : t('apps.builder.title')}
      subtitle={t('apps.builder.subtitle')}
      size="2xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={!draft || generating}
            data-testid="app-builder-save-btn"
            onClick={() => handleSave('save')}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <Save className="h-3.5 w-3.5" />
            <span>{t('apps.builder.saveOnly')}</span>
          </button>
          <button
            type="button"
            disabled={!draft || generating}
            onClick={() => handleSave('equip')}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-40"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>{t('apps.builder.saveAndEquip')}</span>
          </button>
          <button
            type="button"
            disabled={!draft || generating}
            onClick={() => handleSave('use')}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-40"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>{t('apps.builder.saveAndUse')}</span>
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Left: Conversational Studio */}
          <div
            className="flex min-h-[340px] flex-col rounded-2xl border"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5 max-h-[300px]">
              {turns.length === 0 && !generating && (
                <div className="space-y-3 py-4">
                  <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    <Sparkles className="h-4 w-4" style={{ color: 'var(--mo-tone-accent-icon)' }} />
                    <span>{t('apps.builder.chatWelcomeTitle')}</span>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('apps.builder.chatWelcomeDesc')}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {inspirations.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => void sendMessage(chip)}
                        className="mo-hover h-7 cursor-pointer rounded-full border px-2.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className="max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed"
                    style={{
                      backgroundColor:
                        turn.role === 'user' ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                      color: turn.role === 'user' ? 'var(--mo-send-fg)' : 'var(--mo-fg-primary)',
                      border:
                        turn.role === 'assistant' ? '1px solid var(--mo-border-default)' : undefined,
                    }}
                  >
                    {turn.text}
                  </div>
                </div>
              ))}

              {generating && (
                <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t('apps.builder.generating')}</span>
                </div>
              )}

              {error && (
                <div
                  className="rounded-xl border px-3 py-2 text-[11px]"
                  style={{
                    backgroundColor: 'var(--mo-tone-danger-bg)',
                    borderColor: 'var(--mo-tone-danger-border)',
                    color: 'var(--mo-tone-danger-fg)',
                  }}
                >
                  {error}
                </div>
              )}
              <div ref={scrollEndRef} />
            </div>

            {draft && !generating && (
              <div
                className="flex flex-wrap gap-1 border-t px-3 py-2"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {refineChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void sendMessage(chip)}
                    className="mo-hover h-6 cursor-pointer rounded-full border px-2 text-[10.5px]"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    + {chip}
                  </button>
                ))}
              </div>
            )}

            <div
              className="flex items-end gap-2 border-t p-2.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <textarea
                rows={2}
                data-testid="app-builder-chat-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(input);
                  }
                }}
                placeholder={
                  draft ? t('apps.builder.refinePlaceholder') : t('apps.builder.inputPlaceholder')
                }
                className="min-h-[42px] flex-1 resize-none rounded-xl border bg-transparent px-3 py-2 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
              <button
                type="button"
                data-testid="app-builder-send-btn"
                disabled={generating || !input.trim()}
                onClick={() => void sendMessage(input)}
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:opacity-40"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                aria-label={t('apps.builder.send')}
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Right: Live 3D Preview & Icon Picker */}
          <div className="space-y-3">
            {!draft ? (
              <div
                className="flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-2xl border border-dashed p-6 text-center"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div
                  data-testid="icon-library-showcase"
                  className="grid grid-cols-4 gap-2.5"
                >
                  {(
                    [
                      'table',
                      'scale',
                      'camera',
                      'mail',
                      'database',
                      'rocket',
                      'palette',
                      'sparkles',
                    ] as const
                  ).map((showcaseIcon) => (
                    <AppIconBadge key={showcaseIcon} icon={showcaseIcon} size="md" />
                  ))}
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t('apps.builder.previewEmptyTitle')}
                  </div>
                  <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('apps.builder.previewEmptyDesc')}
                  </p>
                  <p className="text-[10.5px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('apps.iconLib.showcaseHint')}
                  </p>
                </div>
              </div>
            ) : (
              <div data-testid="app-builder-live-preview" className="space-y-3">
                {/* Live Preview Card */}
                <div
                  className="space-y-3 rounded-2xl border p-4"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
                  }}
                >
                  <div className="flex items-start gap-3.5">
                    <AppIconBadge key={`${draft.icon}-${draft.color}`} icon={draft.icon} color={draft.color} size="lg" live />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                          {draft.name}
                        </h3>
                        <span
                          className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: theme.wellBg,
                            borderColor: theme.wellBorder,
                            color: theme.wellFg,
                          }}
                        >
                          {t(`apps.cat.${draft.category}`)}
                        </span>
                        {sourceBadge === 'ai' && (
                          <span
                            className="rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium"
                            style={{
                              backgroundColor: 'var(--mo-tone-success-bg)',
                              borderColor: 'var(--mo-tone-success-border)',
                              color: 'var(--mo-tone-success-fg)',
                            }}
                          >
                            AI
                          </span>
                        )}
                      </div>
                      <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {draft.tagline}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {draft.deliverables.map((item) => (
                      <span
                        key={item}
                        className="rounded-full px-2 py-0.5 text-[10px]"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {item}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    {draft.workflow.slice(0, 4).map((step, i) => (
                      <span key={`${step}-${i}`} className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {i > 0 && <ArrowRight className="h-2.5 w-2.5 opacity-50" />}
                        <span>{step}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* 32-Icon × 10-Jewel-Color 3D Library Picker */}
                <AppIconLibraryPicker
                  selectedIcon={draft.icon}
                  selectedColor={draft.color}
                  onSelectIcon={handlePickIcon}
                  onSelectColor={handlePickColor}
                />

                {/* Collapsible Manual Fine-Tune */}
                <div
                  className="rounded-2xl border"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <button
                    type="button"
                    onClick={() => setManualOpen((v) => !v)}
                    className="mo-hover flex w-full cursor-pointer items-center justify-between px-3 py-2 text-[11px] font-medium"
                    style={{ color: 'var(--mo-fg-secondary)' }}
                  >
                    <span>{t('apps.builder.manualToggle')}</span>
                    {manualOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  </button>
                  {manualOpen && (
                    <div
                      className="max-h-56 space-y-2.5 overflow-y-auto border-t p-3 text-xs"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="space-y-1">
                        <label className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('apps.builder.fieldName')}
                        </label>
                        <UiInput
                          value={draft.name}
                          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('apps.builder.fieldCategory')}
                        </label>
                        <div className="flex flex-wrap gap-1">
                          {editableCategories.map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setDraft({ ...draft, category: cat })}
                              className="cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px]"
                              style={{
                                backgroundColor: draft.category === cat ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                                borderColor: draft.category === cat ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                                color: draft.category === cat ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                              }}
                            >
                              {t(`apps.cat.${cat}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('apps.builder.fieldTagline')}
                        </label>
                        <UiInput
                          value={draft.tagline}
                          onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('apps.builder.fieldPlaybook')}
                        </label>
                        <UiTextarea
                          rows={3}
                          value={draft.playbook}
                          onChange={(e) => setDraft({ ...draft, playbook: e.target.value })}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Bound Skills & Live MCP Tools Picker */}
                <AppCapabilitiesPicker
                  selectedSkillSlugs={draft.skillSlugs}
                  selectedMcpTools={draft.mcpTools}
                  onChangeSkills={(next) => setDraft({ ...draft, skillSlugs: next })}
                  onChangeMcpTools={(next) => setDraft({ ...draft, mcpTools: next })}
                />
              </div>
            )}
          </div>
      </div>
    </UiModal>
  );
}
