import { computeSafeCodeFence } from '../git-studio/gitStudioContextHelpers';
import type { SshHostAsset } from './sshTypes';

function truncateSnippet(raw: string, maxChars: number): string {
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, maxChars)}\n... (truncated)`;
}

export function buildSshHostDiagnosePrompt(
  host: SshHostAsset | null,
  customQuestion?: string,
): string {
  const question = customQuestion?.trim() ?? '';
  const targetLine = host
    ? `目标主机：\`${host.name}\`（\`${host.username}@${host.hostname}:${host.port}\`，ID: \`${host.id}\`）`
    : '目标主机：当前已配置的 SSH 主机列表';

  if (question) {
    return `${question}\n\n${targetLine}\n请优先使用只读命令排查，如需变更操作请先提交对抗性审查（ssh_review）。`;
  }

  return [
    `请对以下 SSH 主机执行只读健康诊断：`,
    targetLine,
    '',
    '重点排查项：',
    '1. CPU 负载、内存/Swap 占用与高消耗进程；',
    '2. 磁盘分区使用率、inode 与近期异常增长的日志/目录；',
    '3. 关键 systemd 服务状态与最近 50 条错误日志；',
    '4. 给出按 P0/P1/P2 排序的根因判断与可回滚修复建议（变更命令须走审批）。',
  ].join('\n');
}

export interface SshTerminalSelectionPromptParams {
  hostLabel: string;
  hostId: string;
  snippet: string;
  action: 'troubleshoot' | 'explain' | 'custom';
  customQuestion?: string;
  maxChars?: number;
}

export function buildSshTerminalSelectionPrompt(
  params: SshTerminalSelectionPromptParams,
): string {
  const {
    hostLabel,
    hostId,
    snippet,
    action,
    customQuestion,
    maxChars = 10000,
  } = params;

  const body = truncateSnippet(snippet, maxChars);
  const fence = computeSafeCodeFence(body);
  const question = customQuestion?.trim() ?? '';
  const effectiveAction = action === 'custom' && !question ? 'troubleshoot' : action;
  const hostCtx = `主机：\`${hostLabel}\`（ID: \`${hostId}\`）`;

  let header: string;
  switch (effectiveAction) {
    case 'explain':
      header = `请解释这段终端输出的含义、关键指标与潜在影响：\n${hostCtx}`;
      break;
    case 'custom':
      header = `${question}\n\n${hostCtx}`;
      break;
    default:
      header = `请分析这段 SSH 终端输出/报错的根因，并给出下一步只读排查命令与安全修复建议：\n${hostCtx}`;
      break;
  }

  return `${header}\n\n${fence}text\n${body}\n${fence}`;
}

export interface SshRemoteFilePromptParams {
  hostLabel: string;
  hostId: string;
  remotePath: string;
  snippet: string;
  isSelection?: boolean;
  maxChars?: number;
}

export function buildSshRemoteFilePrompt(params: SshRemoteFilePromptParams): string {
  const {
    hostLabel,
    hostId,
    remotePath,
    snippet,
    isSelection = false,
    maxChars = 12000,
  } = params;

  const body = truncateSnippet(snippet, maxChars);
  const fence = computeSafeCodeFence(body);
  const scopeLabel = isSelection ? '选中片段' : '文件内容';

  return [
    `请审查远程文件 \`${remotePath}\` 的${scopeLabel}，重点检查安全风险、语法/边界问题及幂等性建议：`,
    `主机：\`${hostLabel}\`（ID: \`${hostId}\`）`,
    '',
    `${fence}text`,
    body,
    `${fence}`,
  ].join('\n');
}

export interface SshContainerLogPromptParams {
  title: string;
  output: string;
  maxChars?: number;
}

export function buildSshContainerLogPrompt(params: SshContainerLogPromptParams): string {
  const { title, output, maxChars = 12000 } = params;
  const body = truncateSnippet(output, maxChars);
  const fence = computeSafeCodeFence(body);
  return [
    `请分析以下容器/K8s 日志（\`${title}\`）中的报错原因，并给出定位步骤与修复方案：`,
    '',
    `${fence}log`,
    body,
    `${fence}`,
  ].join('\n');
}
