import { describe, expect, it } from 'vitest';
import { filterSelectOptions, type UiSelectOption } from '../components/ui/Select';
import { resolveCompanionForTurn } from '../features/workspace/workspaceTypes';

describe('Wave 5 final polish helpers', () => {
  it('resolves companion avatar via activeDmCompanion when topic message has no XML tags', () => {
    const architect = {
      id: 'bot_arch',
      name: '架构师',
      rolePrompt: null,
      defaultHarness: 'codex',
      defaultModel: null,
      updatedAt: 0,
      avatarEmoji: '🚀',
      avatarJson: JSON.stringify({ emoji: '🚀', color: '#f97316' }),
    };
    const resolved = resolveCompanionForTurn(
      '用架构师视角一句话评价当前项目核心入口。',
      'codex',
      null,
      [architect],
      architect,
    );
    expect(resolved).not.toBeNull();
    expect(resolved?.name).toBe('架构师');
    expect(resolved?.avatarEmoji).toBe('🚀');
  });

  it('filters select options case-insensitively across label, description, group, and value', () => {
    const opts: UiSelectOption[] = [
      { value: 'cli::codex', label: 'Codex CLI', description: 'GPT-6.3-astra · 已认证', group: '本地 CLI 引擎' },
      { value: 'local::ollama::gemma4', label: 'Gemma 4', description: 'Ollama · Free', group: '本地免费模型' },
      { value: 'local::magpie::gpt-6.2-sol', label: 'GPT-6.2 Sol', description: 'ChatGPT', group: 'Magpie 路由' },
    ];
    expect(filterSelectOptions(opts, '  ')).toHaveLength(3);
    expect(filterSelectOptions(opts, 'gemma').map((o) => o.value)).toEqual(['local::ollama::gemma4']);
    expect(filterSelectOptions(opts, 'chatgpt').map((o) => o.value)).toEqual(['local::magpie::gpt-6.2-sol']);
    expect(filterSelectOptions(opts, '本地 cli').map((o) => o.value)).toEqual(['cli::codex']);
    expect(filterSelectOptions(opts, 'gpt-6.2').map((o) => o.value)).toEqual(['local::magpie::gpt-6.2-sol']);
    expect(filterSelectOptions(opts, 'nonexistent')).toEqual([]);
  });
});
