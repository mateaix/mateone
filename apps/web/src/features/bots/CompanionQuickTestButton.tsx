import { useEffect, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { getConnectionConfig } from '../../lib/connection';
import {
  streamLocalCliTurn,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { PREF_HIDDEN_KEY, readJsonMap, readLocalCliPrefs } from '../models/modelPrefs';
import {
  formatFallbackSelectionLabel,
  getStoredWorkspaceRoot,
  type CustomProviderOption,
  type DiscoveredLocalModel,
} from '../workspace/workspaceTypes';
import { resolveRouteForSelectionPure } from '../workspace/workspaceRouting';
import { resolveCompanionExecution } from '../workspace/companionExecution';
import {
  COMPANION_STATS_UPDATED_EVENT,
  getCompanionStats,
  recordCompanionProbe,
  type CompanionStatsEntry,
} from './companionStatsStore';
import { formatProbeErrorMessage } from './botCreationDraft';
import { normalizeBotProfile, type RawBotProfile } from './companionTypes';

export function CompanionQuickTestButton({
  bot,
  cliHarnesses,
  localModels,
  providers,
  compact = false,
}: {
  bot: RawBotProfile;
  cliHarnesses: LocalCliHarnessInfo[];
  localModels: DiscoveredLocalModel[];
  providers: CustomProviderOption[];
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  const [testing, setTesting] = useState(false);
  const [stats, setStats] = useState<CompanionStatsEntry>(() => getCompanionStats(bot.id));

  useEffect(() => {
    setStats(getCompanionStats(bot.id));
    const sync = (ev: Event) => {
      const targetId = (ev as CustomEvent<{ botId?: string }>).detail?.botId;
      if (!targetId || targetId === bot.id) {
        setStats(getCompanionStats(bot.id));
      }
    };
    window.addEventListener(COMPANION_STATS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(COMPANION_STATS_UPDATED_EVENT, sync);
  }, [bot.id]);

  const handleProbe = async () => {
    if (testing) return;
    setTesting(true);
    const norm = normalizeBotProfile(bot);
    const started = Date.now();
    const cliPrefsMap = readLocalCliPrefs();
    const hiddenModelMap = readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {});
    const resolveRoute = (sel: string) =>
      resolveRouteForSelectionPure({
        sel,
        localModels,
        providers,
        hiddenModelMap,
        cliHarnesses,
        cliPrefsMap,
      });
    const exec = resolveCompanionExecution({
      bot: {
        ...bot,
        rolePrompt: norm.rolePrompt,
      },
      explicit: true,
      baseRoute: { route: 'auto' },
      baseSelection: 'auto',
      cliHarnesses,
      cliPrefsMap,
      workspaceRoot: getStoredWorkspaceRoot(),
      skills: [],
      memories: [],
      resolveRoute,
      describeSelectionLabel: (sel) => (sel === 'auto' ? 'auto' : formatFallbackSelectionLabel(sel)),
      locale,
    });

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 30_000);
    let engineLabel = exec.routeBadge || norm.defaultHarness;
    let outText = '';

    try {
      if (exec.effectiveRoute.route === 'cli' && exec.effectiveRoute.cliHarnessKind) {
        const cliKind = exec.effectiveRoute.cliHarnessKind;
        engineLabel = cliKind;
        const pref = cliPrefsMap[cliKind];
        const credMode = pref?.credentialMode === 'bridge' ? 'bridge' : 'native';
        const cliSummary = await streamLocalCliTurn(
          {
            harnessKind: cliKind,
            cwd: exec.workspaceOverride || getStoredWorkspaceRoot(),
            prompt: 'Reply with OK only.',
            interactivePermissions: false,
            model: exec.modelOverride || pref?.defaultModel || undefined,
            binaryPath: pref?.customBinaryPath?.trim() || undefined,
            permissionMode: 'plan',
            credentialMode: credMode,
            baseUrl: credMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
            signal: controller.signal,
          },
          {
            onDelta: (chunk) => {
              outText += chunk;
            },
          },
        );
        outText = outText || cliSummary.finalText;
      } else if (
        exec.effectiveRoute.route === 'local' &&
        exec.effectiveRoute.localBaseUrl &&
        exec.effectiveRoute.modelId
      ) {
        engineLabel = exec.modelOverride || exec.effectiveRoute.modelId;
        const res = await streamLocalModelChat({
          baseUrl: exec.effectiveRoute.localBaseUrl,
          model: exec.modelOverride || exec.effectiveRoute.modelId,
          messages: [{ role: 'user', content: 'Reply OK' }],
          signal: controller.signal,
          onDelta: (chunk) => {
            outText += chunk;
          },
        });
        outText = outText || res.content;
      } else {
        const availCli = cliHarnesses.find((h) => h.kind === norm.defaultHarness && h.available);
        if (!availCli && localModels.length === 0 && providers.length === 0) {
          throw new Error(t('companionProbe.noRouteError'));
        }
        outText = 'ready';
      }

      const latencyMs = Date.now() - started;
      const next = recordCompanionProbe(bot.id, {
        status: outText.trim().length > 0 ? 'ok' : 'ok',
        latencyMs,
        engine: engineLabel,
        error: null,
      });
      setStats(next);
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = formatProbeErrorMessage(err, t('companionProbe.timeoutError'));
      const next = recordCompanionProbe(bot.id, {
        status: 'error',
        latencyMs,
        engine: engineLabel,
        error: msg,
      });
      setStats(next);
    } finally {
      window.clearTimeout(timeoutId);
      setTesting(false);
    }
  };

  const statusTitle =
    stats.lastProbeStatus === 'ok'
      ? t('companionProbe.okTitle', {
          engine: stats.lastProbeEngine ?? bot.defaultHarness,
          ms: stats.lastProbeLatencyMs ?? 0,
        })
      : stats.lastProbeStatus === 'error'
        ? t('companionProbe.errTitle', {
            error: stats.lastProbeError ?? 'unknown',
          })
        : t('companionProbe.idleTitle');

  return (
    <button
      type="button"
      data-testid={`companion-probe-btn-${bot.id}`}
      onClick={(e) => {
        e.stopPropagation();
        void handleProbe();
      }}
      disabled={testing}
      title={statusTitle}
      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium disabled:opacity-60"
      style={{
        borderColor:
          stats.lastProbeStatus === 'ok'
            ? 'rgba(16,185,129,0.45)'
            : stats.lastProbeStatus === 'error'
              ? 'rgba(239,68,68,0.45)'
              : 'var(--mo-border-default)',
        color:
          stats.lastProbeStatus === 'ok'
            ? '#10b981'
            : stats.lastProbeStatus === 'error'
              ? '#ef4444'
              : 'var(--mo-fg-secondary)',
      }}
    >
      {testing ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : stats.lastProbeStatus === 'ok' ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : stats.lastProbeStatus === 'error' ? (
        <AlertCircle className="h-3 w-3" />
      ) : (
        <Activity className="h-3 w-3" />
      )}
      {!compact && (
        <span className="tabular-nums">
          {testing
            ? t('companionProbe.testing')
            : stats.lastProbeStatus === 'ok' && stats.lastProbeLatencyMs !== null
              ? `${stats.lastProbeLatencyMs}ms`
              : stats.lastProbeStatus === 'error'
                ? t('companionProbe.failed')
                : t('companionProbe.testBtn')}
        </span>
      )}
    </button>
  );
}
