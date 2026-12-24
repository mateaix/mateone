import { normalizeExtraDirPath } from '../workspace/extraDirsStore';
import { listProjectDocs, type ProjectDocItemDto } from './projectsApi';
import type { ManagedProject } from './projectsStore';

export const AUTO_CHECKPOINT_EVENT = 'mateone:project-auto-checkpoint';

const MAX_DOCS_SUMMARY_CHARS = 2400;
const docsSummaryCache = new Map<string, string>();

function formatDocsSummary(docs: readonly ProjectDocItemDto[]): string {
  const parts: string[] = [];
  let used = 0;
  for (const doc of docs) {
    const content = doc.content.trim();
    if (!content) continue;
    const room = MAX_DOCS_SUMMARY_CHARS - used;
    if (room < 60) break;
    const slice = content.length > room ? `${content.slice(0, room - 3)}...` : content;
    const block = `### ${doc.title} (${doc.relPath})\n${slice}`;
    parts.push(block);
    used += block.length;
  }
  return parts.join('\n\n');
}

export async function refreshProjectDocsCache(rootPath: string): Promise<string> {
  const key = normalizeExtraDirPath(rootPath);
  if (!key || key === '.') return '';
  try {
    const docs = await listProjectDocs(rootPath);
    const summary = formatDocsSummary(Array.isArray(docs) ? docs : []);
    docsSummaryCache.set(key, summary);
    return summary;
  } catch {
    return docsSummaryCache.get(key) ?? '';
  }
}

export function getCachedProjectDocsSummary(rootPath: string): string {
  const key = normalizeExtraDirPath(rootPath);
  if (!key || key === '.') return '';
  return docsSummaryCache.get(key) ?? '';
}

export function seedProjectDocsCacheForTest(rootPath: string, summary: string): void {
  const key = normalizeExtraDirPath(rootPath);
  if (!key || key === '.') return;
  docsSummaryCache.set(key, summary.slice(0, MAX_DOCS_SUMMARY_CHARS));
}

export function clearProjectDocsCache(): void {
  docsSummaryCache.clear();
}

export function buildProjectQualitySystemPrompt(params: {
  project: ManagedProject;
  docsSummary?: string;
  isZh?: boolean;
}): string {
  const { project, docsSummary = '', isZh = true } = params;
  const trimmedDocs = docsSummary.trim().slice(0, MAX_DOCS_SUMMARY_CHARS);

  if (project.kind === 'code') {
    const lines = isZh
      ? [
          `[PROJECT ENGINEERING QUALITY LOOP — ${project.name}]`,
          `当前处于专属代码项目「${project.name}」（根目录：${project.rootPath}）。${project.summary ? `目标：${project.summary}` : ''}`,
          '请严格遵循以下工程闭环，避免需求失控、重复开发与低质量堆积：',
          '1. 规划对齐：修改前先核对现有模块与规范文档，保持改动最小清晰。',
          '2. 规范执行：复用已有组件和工具，避免硬编码、大文件堆砌或无关重构。',
          '3. 自审把关：检查边界条件、空态/错误态及安全隐患。',
          '4. 测试验证：尽可能运行相关测试/构建并如实汇报结果。',
          '5. 里程碑快照：完成后系统会自动保存本地安全快照（无需让用户手动执行 Git 命令）。',
        ]
      : [
          `[PROJECT ENGINEERING QUALITY LOOP — ${project.name}]`,
          `Active code project: "${project.name}" (root: ${project.rootPath}).${project.summary ? ` Goal: ${project.summary}` : ''}`,
          'Follow this built-in quality loop to avoid scope creep, duplication, and messy code:',
          '1. Plan first: inspect existing modules and specs before making changes.',
          '2. Clean execution: reuse helpers, keep edits minimal, modular, and decoupled.',
          '3. Self-review: check edge cases, error handling, and security.',
          '4. Verify: run relevant tests/builds and report real outcomes.',
          '5. Milestone snapshot: local version protection automatically checkpoints work — do not ask the user to run raw Git commands.',
        ];
    if (trimmedDocs) {
      lines.push('', isZh ? '#### 项目规范摘要' : '#### Project Specs Summary', trimmedDocs);
    }
    return lines.join('\n');
  }

  const lines = isZh
    ? [
        `[PROJECT DELIVERY LOOP — ${project.name}]`,
        `当前处于专属项目「${project.name}」（目录：${project.rootPath}）。${project.summary ? `目标：${project.summary}` : ''}`,
        '交付要求：直接输出结构清晰、去 AI 味、可立即使用的成品内容；涉及完整文档或原型时方便用户一键归档到 deliverables/ 目录。无需向用户解释 Git/Worktree/MCP 等底层概念。',
      ]
    : [
        `[PROJECT DELIVERY LOOP — ${project.name}]`,
        `Active project: "${project.name}" (folder: ${project.rootPath}).${project.summary ? ` Goal: ${project.summary}` : ''}`,
        'Delivery standard: produce crisp, ready-to-use outcomes suitable for archiving into deliverables/. Keep technical plumbing (Git/Worktree/MCP) hidden from the user.',
      ];
  if (trimmedDocs) {
    lines.push('', isZh ? '#### 项目简报与计划' : '#### Project Brief & Plan', trimmedDocs);
  }
  return lines.join('\n');
}
