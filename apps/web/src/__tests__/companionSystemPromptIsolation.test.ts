import { describe, expect, it } from 'vitest';
import {
  buildScopedMemoryContextBlock,
  filterMemoriesForWorkspace,
  isSeededDemoMemory,
} from '../lib/localMemoryStore';
import {
  buildCliCompanionPrompt,
  buildCompanionSystemPrompt,
} from '../features/workspace/companionExecution';

describe('companionSystemPromptIsolation', () => {
  const seededDlp = {
    id: 'orgmem_baseline_dlp',
    scope: 'organization',
    scopeId: 'org-default',
    tags: ['architecture', 'security', 'dlp', 'shared-org'],
    title: 'Architecture & DLP Security Baseline',
    content: 'All outbound cloud LLM calls must route through llm-bridge.',
  };
  const seededSre = {
    id: 'orgmem_baseline_sre',
    scope: 'organization',
    scopeId: 'org-default',
    tags: ['sre', 'incident', 'shared-org'],
    title: 'Production Incident Triage & Hotfix Runbook',
    content: 'For P1 alerts, create an isolated Git worktree.',
  };
  const userPref = {
    id: 'umem_1',
    scope: 'user',
    scopeId: null,
    tags: ['style'],
    title: 'Response Style',
    content: 'Prefer concise Chinese answers with concrete file paths.',
  };
  const deskDiveProj = {
    id: 'pmem_dd',
    scope: 'project',
    scopeId: '/Users/mate/Codes/Open-Source/ai/DeskDive',
    tags: ['rust'],
    title: 'DeskDive Invariant',
    content: 'Decider may only escalate risk.',
  };
  const otherProj = {
    id: 'pmem_other',
    scope: 'project',
    scopeId: '/Users/mate/Codes/other/foo',
    tags: ['node'],
    title: 'Other Repo Rule',
    content: 'Do not leak into DeskDive.',
  };

  it('excludes seeded demo baseline memories and unrelated projects', () => {
    expect(isSeededDemoMemory(seededDlp)).toBe(true);
    expect(isSeededDemoMemory(seededSre)).toBe(true);
    expect(isSeededDemoMemory(userPref)).toBe(false);

    const kept = filterMemoriesForWorkspace(
      [seededDlp, seededSre, userPref, deskDiveProj, otherProj],
      '/Users/mate/Codes/Open-Source/ai/DeskDive',
    );
    expect(kept.map((m) => m.id)).toEqual(['umem_1', 'pmem_dd']);

    const block = buildScopedMemoryContextBlock(
      [seededDlp, seededSre, userPref, deskDiveProj, otherProj],
      '/Users/mate/Codes/Open-Source/ai/DeskDive',
    );
    expect(block).toContain('Response Style');
    expect(block).toContain('DeskDive Invariant');
    expect(block).not.toContain('DLP Security Baseline');
    expect(block).not.toContain('Hotfix Runbook');
    expect(block).not.toContain('Other Repo Rule');
  });

  it('builds clean Markdown companion instructions with no square-bracket wrappers or cwd duplication', () => {
    const prompt = buildCompanionSystemPrompt({
      bot: {
        id: 'bot_arch',
        name: '架构师',
        rolePrompt: '专注于架构边界与关键路径分析',
        defaultHarness: 'codex',
      },
      workspaceRoot: '/Users/mate/Codes/Open-Source/ai/DeskDive',
      memories: [seededDlp, seededSre, userPref, deskDiveProj, otherProj],
      locale: 'zh-CN',
    });
    expect(prompt).toContain('## Role');
    expect(prompt).toContain('## Memory');
    expect(prompt).toContain('Response Style');
    expect(prompt).toContain('DeskDive Invariant');
    expect(prompt).not.toContain('DLP Security Baseline');
    expect(prompt).not.toContain('Hotfix Runbook');
    expect(prompt).not.toContain('/Users/mate/Codes/Open-Source/ai/DeskDive');
    expect(prompt).not.toContain('[COMPANION ROLE & SYSTEM INSTRUCTIONS]');
    expect(prompt).not.toContain('[USER REQUEST]');
  });

  it('formats fallback CLI prompt as clean Markdown without bracket tags', () => {
    const out = buildCliCompanionPrompt('## Role\nArchitect', 'Explain main.rs');
    expect(out).toBe('## Role\nArchitect\n\n---\n\nExplain main.rs');
    expect(out).not.toContain('[COMPANION');
    expect(out).not.toContain('[USER REQUEST]');
  });
});
