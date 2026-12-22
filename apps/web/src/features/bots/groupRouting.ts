import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import type { DiscoveredLocalModel } from '../models/types';
import type { ResolvedRoute } from '../workspace/workspaceTypes';

const PREFERRED_CLI_ORDER = ['codex', 'claude-code', 'opencode'] as const;

export function resolveGroupBaseRoute(params: {
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  resolveRoute: (sel: string) => ResolvedRoute;
}): { baseSelection: string; baseRoute: ResolvedRoute } {
  const { cliHarnesses, cliPrefsMap, localModels, resolveRoute } = params;

  const isReadyCli = (h: LocalCliHarnessInfo) => {
    if (h.kind === 'taiyi') return false;
    const pref = cliPrefsMap[h.kind];
    if (!h.available || pref?.enabled === false) return false;
    return Boolean(
      h.loggedIn || (pref?.credentialMode === 'bridge' && h.capabilities?.customBaseUrl !== false),
    );
  };

  for (const preferredKind of PREFERRED_CLI_ORDER) {
    const match = cliHarnesses.find((h) => h.kind === preferredKind && isReadyCli(h));
    if (!match) continue;
    const sel = `cli::${match.kind}`;
    const route = resolveRoute(sel);
    if (route.route === 'cli') {
      return { baseSelection: sel, baseRoute: route };
    }
  }

  for (const h of cliHarnesses) {
    if (!isReadyCli(h)) continue;
    const sel = `cli::${h.kind}`;
    const route = resolveRoute(sel);
    if (route.route === 'cli') {
      return { baseSelection: sel, baseRoute: route };
    }
  }

  const orderedLocalModels = [
    ...localModels.filter((m) => m.runtime.toLowerCase() !== 'magpie'),
    ...localModels.filter((m) => m.runtime.toLowerCase() === 'magpie'),
  ];
  for (const model of orderedLocalModels) {
    const sel = `local::${model.runtime}::${model.id}`;
    const route = resolveRoute(sel);
    if (route.route === 'local') {
      return { baseSelection: sel, baseRoute: route };
    }
  }

  return { baseSelection: 'auto', baseRoute: resolveRoute('auto') };
}
