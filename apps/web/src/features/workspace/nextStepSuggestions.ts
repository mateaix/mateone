export interface NextStepSuggestion {
  id: string;
  label: string;
  prompt: string;
  kind: 'code' | 'design' | 'plan' | 'team';
}

function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function looksLikeErrorOrRefusal(text: string): boolean {
  const sample = text.slice(0, 220).toLowerCase();
  return (
    sample.startsWith('error:') ||
    sample.startsWith('failed to') ||
    sample.includes('api key is missing') ||
    sample.includes('rate limit exceeded') ||
    sample.includes('请求失败')
  );
}

export function deriveNextStepSuggestions({
  content,
  hasChangeSet = false,
  isZh = true,
}: {
  content: string;
  hasChangeSet?: boolean;
  isZh?: boolean;
}): NextStepSuggestion[] {
  const clean = stripThinking(content);
  if (!clean) return [];
  if (!hasChangeSet && clean.length < 80) return [];
  if (looksLikeErrorOrRefusal(clean)) return [];

  if (/```html\b/i.test(clean)) {
    return isZh
      ? [
          {
            id: 'html-dark-states',
            label: '补充暗色模式与交互细节',
            prompt: '基于上面的 HTML 原型，补充暗色模式配色、空状态与加载/悬停交互细节，输出完整单文件 HTML。',
            kind: 'design',
          },
          {
            id: 'html-to-react',
            label: '转换为 React 组件',
            prompt: '将上面的 HTML 原型重构为可直接复用的 React + Tailwind 组件，保留现有层级与响应式布局。',
            kind: 'code',
          },
          {
            id: 'html-critique',
            label: '批判性审视并精简交互',
            prompt: '从极简产品体验视角审视上面的界面原型，指出 3 个最值得砍掉或优化的阻力点并给出修改后的精简建议。',
            kind: 'design',
          },
        ]
      : [
          {
            id: 'html-dark-states',
            label: 'Add dark mode & edge states',
            prompt: 'Extend the HTML prototype above with dark mode support, empty/loading states, and refined hover interactions in one self-contained file.',
            kind: 'design',
          },
          {
            id: 'html-to-react',
            label: 'Convert to React component',
            prompt: 'Convert the HTML prototype above into a clean, reusable React + Tailwind component while keeping its visual hierarchy and responsiveness.',
            kind: 'code',
          },
          {
            id: 'html-critique',
            label: 'Critique UX & cut friction',
            prompt: 'Review the UI prototype above with a minimalist product lens. Identify 3 friction points to simplify or remove.',
            kind: 'design',
          },
        ];
  }

  const hasCodeBlock = /```(?:ts|tsx|js|jsx|rs|rust|java|py|python|go|sql|sh|bash|zsh)\b/i.test(clean);
  if (hasChangeSet || hasCodeBlock) {
    return isZh
      ? [
          {
            id: 'code-tests',
            label: '补充边界单元测试',
            prompt: '针对上面的改动或代码，补充覆盖边界条件与异常路径的单元测试，并给出精简断言。',
            kind: 'code',
          },
          {
            id: 'code-review',
            label: '审查风险与边界条件',
            prompt: '对上面的实现做一次严格 Code Review，聚焦空值/并发/权限/兼容性风险，按严重程度列出改进点。',
            kind: 'code',
          },
          {
            id: 'code-pr-summary',
            label: '生成 Commit / PR 说明',
            prompt: '基于上面的改动，生成一份简洁、清晰的 Commit Message 与 PR 说明（含验证步骤）。',
            kind: 'plan',
          },
        ]
      : [
          {
            id: 'code-tests',
            label: 'Add edge-case unit tests',
            prompt: 'Write focused unit tests covering boundary cases and error paths for the code above.',
            kind: 'code',
          },
          {
            id: 'code-review',
            label: 'Review risks & edge cases',
            prompt: 'Perform a strict code review of the implementation above focusing on null handling, concurrency, permissions, and regressions.',
            kind: 'code',
          },
          {
            id: 'code-pr-summary',
            label: 'Draft commit / PR summary',
            prompt: 'Draft a concise commit message and PR summary (including verification steps) for the changes above.',
            kind: 'plan',
          },
        ];
  }

  const headingCount = (clean.match(/^##\s+/gm) ?? []).length;
  if (/```mermaid\b/i.test(clean) || headingCount >= 2) {
    return isZh
      ? [
          {
            id: 'plan-tasks',
            label: '拆解为可执行开发清单',
            prompt: '将上面的方案拆解为按依赖排序的可执行开发清单，每项标注核心文件、改动目标与验收标准。',
            kind: 'plan',
          },
          {
            id: 'plan-stress-test',
            label: '对抗评审潜在风险与取舍',
            prompt: '对上面的方案进行对抗性评审，指出最容易出问题的 3 个假设、性能瓶颈或替代方案。',
            kind: 'team',
          },
          {
            id: 'plan-exec-brief',
            label: '提炼 3 点核心结论',
            prompt: '用 3 条不超过 25 字的要点提炼上面方案的核心决策、最大风险与下一步行动。',
            kind: 'plan',
          },
        ]
      : [
          {
            id: 'plan-tasks',
            label: 'Break into engineering tasks',
            prompt: 'Break the proposal above into an ordered checklist of concrete engineering tasks with target files and acceptance criteria.',
            kind: 'plan',
          },
          {
            id: 'plan-stress-test',
            label: 'Stress-test risks & trade-offs',
            prompt: 'Critically stress-test the proposal above: highlight the 3 riskiest assumptions, bottlenecks, and simpler alternatives.',
            kind: 'team',
          },
          {
            id: 'plan-exec-brief',
            label: '3-bullet executive summary',
            prompt: 'Distill the proposal above into 3 crisp bullets: key decision, biggest risk, and immediate next step.',
            kind: 'plan',
          },
        ];
  }

  if (clean.length >= 220) {
    return isZh
      ? [
          {
            id: 'analysis-example',
            label: '给出可直接落地的示例',
            prompt: '基于上面的分析，给出一个最小可直接运行或落地的具体示例。',
            kind: 'code',
          },
          {
            id: 'analysis-blindspots',
            label: '补充盲点与替代方案',
            prompt: '检查上面的结论是否存在盲点或隐含假设，并补充 1–2 个值得权衡的替代方案。',
            kind: 'plan',
          },
        ]
      : [
          {
            id: 'analysis-example',
            label: 'Give a concrete runnable example',
            prompt: 'Based on the answer above, provide a minimal concrete example I can run or apply directly.',
            kind: 'code',
          },
          {
            id: 'analysis-blindspots',
            label: 'Check blind spots & alternatives',
            prompt: 'Check the conclusion above for blind spots or hidden assumptions, and suggest 1–2 practical alternatives.',
            kind: 'plan',
          },
        ];
  }

  return [];
}
