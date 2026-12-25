import {
  classifyToolCategory,
  formatToolPayloadForDisplay,
  type ToolPhaseCategory,
} from './workGroupSummary';

const SHELL_WRAPPER_RE =
  /^(?:\/usr\/bin\/env\s+)?(?:\/?(?:usr\/)?(?:local\/)?(?:bin\/)?(?:zsh|bash|sh|fish)(?:\.exe)?)\s+(?:-[a-z]*c[a-z]*)\s+/i;
const CMD_WRAPPER_RE = /^cmd(?:\.exe)?\s+\/c\s+/i;
const PS_WRAPPER_RE = /^(?:pwsh|powershell)(?:\.exe)?\s+(?:-[a-z]+\s+)*-command\s+/i;

function unescapeDoubleQuoted(value: string): string {
  return value.replace(/\\(["\\ntr])/g, (_, ch: string) => {
    if (ch === 'n') return '\n';
    if (ch === 't') return '\t';
    if (ch === 'r') return '\r';
    return ch;
  });
}

function stripMatchingOuterQuotes(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/'\\''/g, "'");
    }
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return unescapeDoubleQuoted(trimmed.slice(1, -1));
    }
  }
  return trimmed;
}

function isShellWrapperText(raw: string): boolean {
  const t = raw.trim();
  return SHELL_WRAPPER_RE.test(t) || CMD_WRAPPER_RE.test(t) || PS_WRAPPER_RE.test(t);
}

export function unwrapShellCommandMultiline(raw: string): string {
  let text = raw.trim();
  if (!text) return '';
  if (SHELL_WRAPPER_RE.test(text)) {
    text = text.replace(SHELL_WRAPPER_RE, '');
  } else if (CMD_WRAPPER_RE.test(text)) {
    text = text.replace(CMD_WRAPPER_RE, '');
  } else if (PS_WRAPPER_RE.test(text)) {
    text = text.replace(PS_WRAPPER_RE, '');
  }
  return stripMatchingOuterQuotes(text).trim();
}

export function unwrapShellCommand(raw: string): string {
  return unwrapShellCommandMultiline(raw).replace(/\s+/g, ' ').trim();
}

function extractJsonStringField(raw: string, keys: string[]): string | undefined {
  for (const key of keys) {
    const re = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`);
    const match = re.exec(raw);
    if (match && match[1]) {
      return unescapeDoubleQuoted(match[1]).trim();
    }
  }
  return undefined;
}

export interface CleanToolTarget {
  command?: string;
  path?: string;
  query?: string;
  description?: string;
  prompt?: string;
  subagentType?: string;
  cwd?: string;
  isMetadataBlob: boolean;
}

const METADATA_KEYS = new Set([
  'aggregatedOutput',
  'commandActions',
  'command',
  'parsedCmd',
  'callId',
  'exitCode',
  'durationMs',
  'stdout',
  'stderr',
]);

export function extractCleanToolTarget(rawInput?: string | null): CleanToolTarget {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) return { isMetadataBlob: false };
  if (!trimmed.startsWith('{')) {
    if (isShellWrapperText(trimmed)) {
      return { command: trimmed, isMetadataBlob: false };
    }
    return { isMetadataBlob: false };
  }

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const keys = Object.keys(parsed);
      const isMeta = keys.some((k) => METADATA_KEYS.has(k));
      const actionCmd =
        Array.isArray(parsed.commandActions) &&
        parsed.commandActions[0] &&
        typeof parsed.commandActions[0] === 'object' &&
        typeof (parsed.commandActions[0] as Record<string, unknown>).command === 'string'
          ? String((parsed.commandActions[0] as Record<string, unknown>).command).trim()
          : undefined;
      const command =
        typeof parsed.command === 'string' && parsed.command.trim()
          ? parsed.command.trim()
          : typeof parsed.cmd === 'string' && parsed.cmd.trim()
            ? parsed.cmd.trim()
            : actionCmd;
      const path =
        typeof parsed.file_path === 'string' && parsed.file_path.trim()
          ? parsed.file_path.trim()
          : typeof parsed.filePath === 'string' && parsed.filePath.trim()
            ? parsed.filePath.trim()
            : typeof parsed.path === 'string' && parsed.path.trim()
              ? parsed.path.trim()
              : undefined;
      const query =
        typeof parsed.pattern === 'string' && parsed.pattern.trim()
          ? parsed.pattern.trim()
          : typeof parsed.query === 'string' && parsed.query.trim()
            ? parsed.query.trim()
            : typeof parsed.q === 'string' && parsed.q.trim()
              ? parsed.q.trim()
              : typeof parsed.url === 'string' && parsed.url.trim()
                ? parsed.url.trim()
                : undefined;
      const cwd =
        typeof parsed.cwd === 'string' && parsed.cwd.trim() ? parsed.cwd.trim() : undefined;
      const description =
        typeof parsed.description === 'string' && parsed.description.trim()
          ? parsed.description.trim()
          : typeof parsed.title === 'string' && parsed.title.trim()
            ? parsed.title.trim()
            : typeof parsed.task === 'string' && parsed.task.trim()
              ? parsed.task.trim()
              : typeof parsed.summary === 'string' && parsed.summary.trim()
                ? parsed.summary.trim()
                : undefined;
      const prompt =
        typeof parsed.prompt === 'string' && parsed.prompt.trim()
          ? parsed.prompt.trim()
          : undefined;
      const subagentType =
        typeof parsed.subagent_type === 'string' && parsed.subagent_type.trim()
          ? parsed.subagent_type.trim()
          : typeof parsed.subagentType === 'string' && parsed.subagentType.trim()
            ? parsed.subagentType.trim()
            : typeof parsed.agent === 'string' && parsed.agent.trim()
              ? parsed.agent.trim()
              : undefined;
      return {
        command: command || undefined,
        path,
        query,
        description,
        prompt,
        subagentType,
        cwd,
        isMetadataBlob: true,
      };
    }
  } catch {
    // Handle truncated JSON previews (e.g. sliced at 240 chars).
  }

  return {
    command: extractJsonStringField(trimmed, ['command', 'cmd']),
    path: extractJsonStringField(trimmed, ['file_path', 'filePath', 'path']),
    query: extractJsonStringField(trimmed, ['pattern', 'query', 'q', 'url']),
    description: extractJsonStringField(trimmed, ['description', 'title', 'task', 'summary']),
    prompt: extractJsonStringField(trimmed, ['prompt']),
    subagentType: extractJsonStringField(trimmed, ['subagent_type', 'subagentType', 'agent']),
    cwd: extractJsonStringField(trimmed, ['cwd']),
    isMetadataBlob: true,
  };
}

export interface FormattedToolCallDisplay {
  category: ToolPhaseCategory;
  isCommand: boolean;
  primary: string;
  outputSummary: string;
  errorDetail: string;
}

export function formatToolCallDisplay(params: {
  name: string;
  input?: string | null;
  output?: string | null;
}): FormattedToolCallDisplay {
  const rawName = (params.name ?? '').trim() || 'tool';
  const rawInput = (params.input ?? '').trim();
  const rawOutput = (params.output ?? '').trim();
  const target = extractCleanToolTarget(rawInput);
  const nameIsShell = isShellWrapperText(rawName);
  const category = nameIsShell ? 'command' : classifyToolCategory(rawName);
  const isCommand = nameIsShell || category === 'command' || Boolean(target.command);

  let primary: string;
  if (nameIsShell) {
    primary = unwrapShellCommand(rawName);
  } else if (target.command) {
    primary = unwrapShellCommand(target.command);
  } else if (target.path) {
    primary = `${rawName} ${target.path}`;
  } else if (target.query) {
    primary = `${rawName} ${target.query}`;
  } else if (target.description) {
    primary = rawName.toLowerCase().includes(target.description.toLowerCase())
      ? rawName
      : `${rawName}: ${target.description}`;
  } else if (rawInput && !target.isMetadataBlob) {
    const inlineInput = rawInput.replace(/\s+/g, ' ').trim();
    primary =
      inlineInput === rawName || rawName.toLowerCase().includes(inlineInput.toLowerCase())
        ? rawName
        : `${rawName} ${inlineInput}`;
  } else {
    primary = rawName;
  }

  const outputSummary = rawOutput ? rawOutput.replace(/\s+/g, ' ').trim() : '';
  const errorDetail = rawOutput
    ? rawOutput
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
        .slice(0, 6)
        .join('\n')
        .slice(0, 480)
    : '';

  return {
    category,
    isCommand,
    primary: primary || rawName,
    outputSummary,
    errorDetail,
  };
}

export function formatToolInputForModal(
  name: string,
  rawInput?: string | null,
): { text: string; isJson: boolean } {
  const trimmed = (rawInput ?? '').trim();
  const target = extractCleanToolTarget(trimmed);
  if (target.isMetadataBlob && target.command) {
    const cmd = unwrapShellCommandMultiline(target.command);
    const lines = [cmd];
    if (target.cwd) lines.push(`cwd: ${target.cwd}`);
    return { text: lines.join('\n'), isJson: false };
  }
  if (target.isMetadataBlob && (target.description || target.prompt || target.subagentType)) {
    const lines: string[] = [];
    if (target.subagentType) lines.push(`Agent: ${target.subagentType}`);
    if (target.description) lines.push(`Task: ${target.description}`);
    if (target.prompt) lines.push(`Prompt:\n${target.prompt}`);
    if (target.cwd) lines.push(`cwd: ${target.cwd}`);
    return { text: lines.join('\n'), isJson: false };
  }
  if (isShellWrapperText(name) && (!trimmed || target.isMetadataBlob)) {
    const cmd = unwrapShellCommandMultiline(name);
    const lines = [cmd];
    if (target.cwd) lines.push(`cwd: ${target.cwd}`);
    return { text: lines.join('\n'), isJson: false };
  }
  if (trimmed && isShellWrapperText(trimmed)) {
    return { text: unwrapShellCommandMultiline(trimmed), isJson: false };
  }
  return formatToolPayloadForDisplay(rawInput);
}
