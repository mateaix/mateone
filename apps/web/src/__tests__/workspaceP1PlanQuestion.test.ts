import { describe, expect, it } from 'vitest';
import {
  deriveLatestSessionPlan,
  extractTodosFromMarkdown,
  extractTodosFromToolCall,
  normalizeTodoStatus,
} from '../features/workspace/planTodoProjection';
import {
  extractLatestClarificationCard,
  formatClarificationAnswer,
  parseAskUserFromMarkdown,
  parseAskUserFromStructuredBlock,
  parseRecommendedBadge,
} from '../features/workspace/askUserQuestionParser';
import type { SessionMessage } from '../features/workspace/workspaceTypes';

function makeMsg(overrides: Partial<SessionMessage>): SessionMessage {
  return {
    id: overrides.id ?? 'm1',
    sessionId: overrides.sessionId ?? 's1',
    seq: overrides.seq ?? 1,
    role: overrides.role ?? 'assistant',
    harnessKind: overrides.harnessKind ?? 'claude-code',
    senderName: overrides.senderName ?? 'MateOne',
    contentText: overrides.contentText ?? '',
    toolCallsJson: overrides.toolCallsJson ?? null,
    usageJson: overrides.usageJson ?? null,
    createdAt: overrides.createdAt ?? 1,
  };
}

describe('planTodoProjection', () => {
  it('normalizes todo statuses and extracts from plan/todo tools', () => {
    expect(normalizeTodoStatus('done')).toBe('completed');
    expect(normalizeTodoStatus('in_progress')).toBe('in_progress');
    expect(normalizeTodoStatus('pending')).toBe('pending');

    expect(extractTodosFromToolCall('read_file', '{"todos":[]}')).toBeNull();
    const items = extractTodosFromToolCall(
      'TodoWrite',
      JSON.stringify({
        todos: [
          { content: 'Inspect files', status: 'completed' },
          { content: 'Implement card', status: 'in_progress' },
          { content: 'Run tests', status: 'pending' },
        ],
      }),
    );
    expect(items).toHaveLength(3);
    expect(items?.[1].status).toBe('in_progress');
  });

  it('extracts todos from GFM checklists and fenced plan blocks', () => {
    expect(extractTodosFromMarkdown('- [ ] single checkbox')).toBeNull();
    const md = [
      '```markdown',
      '- [x] ignored inside code fence',
      '- [ ] also ignored',
      '```',
      '- [x] Parse plan',
      '- [~] Render UI',
      '- [ ] Verify build',
    ].join('\n');
    const items = extractTodosFromMarkdown(md);
    expect(items?.map((i) => i.status)).toEqual(['completed', 'in_progress', 'pending']);
  });

  it('prefers live tools over stream buffer and persisted messages', () => {
    const persisted = [
      makeMsg({
        id: 'm1',
        contentText: '- [x] Old step 1\n- [ ] Old step 2',
      }),
    ];
    const fromLive = deriveLatestSessionPlan({
      persistedMessages: persisted,
      liveTools: [
        {
          id: 't1',
          name: 'update_plan',
          status: 'done',
          preview: JSON.stringify({ plan: [{ step: 'Live A', status: 'completed' }] }),
        },
      ],
      streamBuffer: '- [ ] Stream step 1\n- [ ] Stream step 2',
    });
    expect(fromLive?.source).toBe('tool');
    expect(fromLive?.items[0].text).toBe('Live A');
    expect(fromLive?.allDone).toBe(true);
  });
});

describe('askUserQuestionParser', () => {
  it('parses recommended badges in English and Chinese', () => {
    expect(parseRecommendedBadge('(Recommended) PostgreSQL')).toEqual({
      label: 'PostgreSQL',
      recommended: true,
    });
    expect(parseRecommendedBadge('SQLite（推荐）')).toEqual({
      label: 'SQLite',
      recommended: true,
    });
    expect(parseRecommendedBadge('MySQL')).toEqual({
      label: 'MySQL',
      recommended: false,
    });
  });

  it('parses structured ask-user blocks and inferred markdown choices', () => {
    const structured = parseAskUserFromStructuredBlock(
      '```ask-user\n{"questions":[{"id":"db","question":"Which DB?","multiSelect":false,"options":[{"label":"Postgres","recommended":true},{"label":"SQLite"}]}]}\n```',
    );
    expect(structured).toHaveLength(1);
    expect(structured?.[0].options[0].recommended).toBe(true);

    const inferred = parseAskUserFromMarkdown(
      'Which features should we enable (select all that apply)?\n\n- **Dark mode**: Default theme\n- **Caching**: Faster loads\n- **Telemetry**',
    );
    expect(inferred?.source).toBe('inferred');
    expect(inferred?.questions[0].multiSelect).toBe(true);
    expect(inferred?.questions[0].options).toHaveLength(3);
    expect(inferred?.questions[0].options[0].description).toBe('Default theme');

    // Non-question list should not trigger card
    expect(parseAskUserFromMarkdown('Summary:\n- One\n- Two\n- Three')).toBeNull();
  });

  it('only extracts clarification card from the trailing assistant message and formats answers', () => {
    const older = makeMsg({
      id: 'a1',
      role: 'assistant',
      contentText: 'Which mode?\n- Fast\n- Safe',
    });
    const newerUser = makeMsg({ id: 'u2', role: 'user', contentText: 'Fast' });
    expect(extractLatestClarificationCard([older, newerUser])).toBeNull();
    expect(extractLatestClarificationCard([older])?.messageId).toBe('a1');

    const answer = formatClarificationAnswer(
      [
        {
          id: 'q1',
          prompt: 'Which mode?',
          multiSelect: true,
          options: [
            { id: 'o1', label: 'Fast' },
            { id: 'o2', label: 'Safe' },
          ],
        },
      ],
      { q1: ['o1', 'o2'] },
      { q1: 'use cache' },
    );
    expect(answer).toBe('Fast, Safe, use cache');
  });
});
