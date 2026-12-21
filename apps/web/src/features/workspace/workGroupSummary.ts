export type ToolPhaseCategory = 'explore' | 'search' | 'edit' | 'command' | 'other';

const SHELL_COMMAND_PREFIX_RE =
  /^\/?(?:usr\/)?(?:local\/)?(?:bin\/)?(?:zsh|bash|sh|fish|pwsh|powershell|cmd)(?:\.exe)?(?:\s|$)/i;

export function classifyToolCategory(toolName: string): ToolPhaseCategory {
  const n = toolName.trim().toLowerCase();
  if (SHELL_COMMAND_PREFIX_RE.test(n)) {
    return 'command';
  }
  if (/(grep|search|glob|find|ripgrep|list_files|locate)/.test(n)) {
    return 'search';
  }
  if (/(read|view|inspect|fetch|open|stat|cat|outline|diff|status|list_dir)/.test(n)) {
    return 'explore';
  }
  if (/(edit|write|patch|create|delete|remove|rename|move|replace|apply|update|insert|append)/.test(n)) {
    return 'edit';
  }
  if (/(bash|zsh|shell|exec|cmd|run|terminal|command|test|build|cargo|mvn|npm|pnpm|git)/.test(n)) {
    return 'command';
  }
  return 'other';
}

const PHASE_ORDER: ToolPhaseCategory[] = ['explore', 'search', 'edit', 'command', 'other'];

export interface ToolWorkGroupSummary {
  total: number;
  running: number;
  failed: number;
  counts: Record<ToolPhaseCategory, number>;
  breakdown: Array<{ category: ToolPhaseCategory; count: number }>;
}

export function summarizeToolWorkGroups(
  tools: Array<{ name: string; status: string }>,
): ToolWorkGroupSummary {
  const counts: Record<ToolPhaseCategory, number> = {
    explore: 0,
    search: 0,
    edit: 0,
    command: 0,
    other: 0,
  };
  let running = 0;
  let failed = 0;

  for (const item of tools) {
    const cat = classifyToolCategory(item.name);
    counts[cat] += 1;
    if (item.status === 'running') running += 1;
    if (item.status === 'error') failed += 1;
  }

  const breakdown = PHASE_ORDER.filter((cat) => counts[cat] > 0).map((cat) => ({
    category: cat,
    count: counts[cat],
  }));

  return {
    total: tools.length,
    running,
    failed,
    counts,
    breakdown,
  };
}

export function formatToolPayloadForDisplay(raw?: string | null): {
  text: string;
  isJson: boolean;
} {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { text: '', isJson: false };
  }
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      return { text: JSON.stringify(parsed, null, 2), isJson: true };
    } catch {
      // fall back to raw text
    }
  }
  return { text: raw ?? '', isJson: false };
}
