import { useEffect, useState } from 'react';
import { Eye, MessageSquare, Pin, Puzzle } from 'lucide-react';
import { useI18n } from '../../i18n';
import { findAppsUsingSkill, type ScenarioAppDef } from '../apps/appsCatalog';
import {
  ALWAYS_ON_SKILLS_EVENT,
  BUILTIN_PROACTIVE_SKILLS,
  readAlwaysOnSkillSlugs,
  toggleAlwaysOnSkill,
  type BuiltinProactiveSkillDef,
} from '../workspace/proactiveCapabilities';
import { PluginCardLinkedApps } from './PluginLinkedAppsStrip';

export function BuiltinSkillsSection({
  query,
  customApps,
  onPreview,
  onLaunchInChat,
  onLaunchApp,
}: {
  query: string;
  customApps: readonly ScenarioAppDef[];
  onPreview: (def: BuiltinProactiveSkillDef) => void;
  onLaunchInChat?: (params: { skillSlug: string }) => void;
  onLaunchApp?: (app: ScenarioAppDef) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const [alwaysOn, setAlwaysOn] = useState<string[]>(() => readAlwaysOnSkillSlugs());

  useEffect(() => {
    const sync = () => setAlwaysOn(readAlwaysOnSkillSlugs());
    window.addEventListener(ALWAYS_ON_SKILLS_EVENT, sync);
    return () => window.removeEventListener(ALWAYS_ON_SKILLS_EVENT, sync);
  }, []);

  const qLower = query.trim().toLowerCase();
  const items = BUILTIN_PROACTIVE_SKILLS.filter((def) => {
    if (def.slug === 'app-creator') return false;
    if (!qLower) return true;
    return (
      def.slug.toLowerCase().includes(qLower) ||
      def.labelZh.toLowerCase().includes(qLower) ||
      def.labelEn.toLowerCase().includes(qLower) ||
      def.summaryZh.toLowerCase().includes(qLower) ||
      def.summaryEn.toLowerCase().includes(qLower)
    );
  });

  if (items.length === 0) return null;

  return (
    <div data-testid="builtin-skills-section" className="space-y-2.5">
      <div
        className="text-[11px] font-medium uppercase tracking-wider"
        style={{ color: 'var(--mo-fg-muted)' }}
      >
        {t('marketplace.builtinSkillsCount', { count: items.length })}
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((def) => {
          const title = isZh ? def.labelZh : def.labelEn;
          const summary = isZh ? def.summaryZh : def.summaryEn;
          const pinned = alwaysOn.includes(def.slug.toLowerCase());
          const linkedApps = findAppsUsingSkill(def.slug, customApps);

          return (
            <div
              key={def.id}
              data-testid={`builtin-skill-card-${def.slug}`}
              className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                      style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                    >
                      <Puzzle className="h-4 w-4" style={{ color: 'var(--mo-fg-primary)' }} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold">{title}</div>
                      <div className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        /{def.slug}
                      </div>
                    </div>
                  </div>
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: 'rgba(16, 185, 129, 0.14)',
                      color: 'rgb(16, 185, 129)',
                    }}
                  >
                    {t('marketplace.builtinBadge')}
                  </span>
                </div>
                <p
                  className="line-clamp-2 text-xs leading-relaxed"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                >
                  {summary}
                </p>
                <PluginCardLinkedApps apps={linkedApps} onLaunchApp={onLaunchApp} />
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-1.5 border-t pt-2.5"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPreview(def)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <Eye className="h-3 w-3" />
                    <span>{t('marketplace.preview')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`pin-builtin-skill-${def.slug}`}
                    onClick={() => setAlwaysOn(toggleAlwaysOnSkill(def.slug))}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                    style={{
                      borderColor: pinned ? 'rgba(16, 185, 129, 0.45)' : 'var(--mo-border-default)',
                      backgroundColor: pinned ? 'rgba(16, 185, 129, 0.1)' : 'transparent',
                      color: pinned ? 'rgb(16, 185, 129)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    <Pin className="h-3 w-3" />
                    <span>{pinned ? t('marketplace.pinnedAlwaysOn') : t('marketplace.pinAlwaysOn')}</span>
                  </button>
                </div>
                {onLaunchInChat && (
                  <button
                    type="button"
                    data-testid={`use-builtin-skill-${def.slug}`}
                    onClick={() => onLaunchInChat({ skillSlug: def.slug })}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>{t('marketplace.useInChat')}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
