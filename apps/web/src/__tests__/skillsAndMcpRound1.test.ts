import { describe, expect, it } from 'vitest';
import {
  normalizeMcpDisplayEndpoint,
  parseSkillMarkdownFile,
} from '../features/marketplace/skillMarkdownParser';
import { mergeAndFilterSlashCommands } from '../features/workspace/composerPalette';
import {
  buildMcpToolChip,
  buildSkillAndMcpSystemPrompt,
  buildSkillChip,
  mergeSystemPrompts,
} from '../features/workspace/skillMcpContext';

describe('Round 1: Skills & MCP end-to-end helpers', () => {
  it('parses SKILL.md YAML frontmatter cleanly', () => {
    const raw = `---
name: Security Auditor
slug: sec-audit
description: Check auth, CORS, and secret handling before release.
tags: [security, review]
---

# Security Audit Guide

Inspect middleware and credentials carefully.`;
    const parsed = parseSkillMarkdownFile(raw, 'SKILL.md');
    expect(parsed.slug).toBe('sec-audit');
    expect(parsed.name).toBe('Security Auditor');
    expect(parsed.summary).toContain('auth, CORS');
    expect(parsed.tags).toEqual(['security', 'review']);
    expect(parsed.contentMarkdown).toContain('# Security Audit Guide');
    expect(parsed.contentMarkdown).not.toContain('---');
  });

  it('falls back to filename and first heading when frontmatter is absent', () => {
    const raw = `# Perf Playbook\n\nProfile hot loops before optimizing.\n\n- Measure first`;
    const parsed = parseSkillMarkdownFile(raw, 'rust-perf.md');
    expect(parsed.slug).toBe('rust-perf');
    expect(parsed.name).toBe('Perf Playbook');
    expect(parsed.summary).toBe('Profile hot loops before optimizing.');
  });

  it('normalizes local Rust MCP Gateway endpoint to active port', () => {
    expect(
      normalizeMcpDisplayEndpoint(
        { name: 'MateOne Rust MCP Gateway', endpointOrCommand: 'http://127.0.0.1:8084/mcp' },
        'http://127.0.0.1:18084',
      ),
    ).toBe('http://127.0.0.1:18084/mcp');

    expect(
      normalizeMcpDisplayEndpoint(
        { name: 'Filesystem MCP', endpointOrCommand: 'npx -y @modelcontextprotocol/server-filesystem .' },
        'http://127.0.0.1:18084',
      ),
    ).toBe('npx -y @modelcontextprotocol/server-filesystem .');
  });

  it('exposes skills in slash menu as structured chip actions instead of raw markdown dumps', () => {
    const items = mergeAndFilterSlashCommands(
      [
        {
          id: 's1',
          slug: 'learn',
          name: 'Learn',
          summary: 'Capture lessons',
          contentMarkdown: '# Huge Skill Body\n'.repeat(200),
        },
      ],
      'learn',
    );
    expect(items.length).toBe(1);
    expect(items[0].category).toBe('skill');
    expect(items[0].actionKind).toBe('action');
    expect(items[0].template).toBeUndefined();
    expect(items[0].skill?.slug).toBe('learn');
  });

  it('isolates skill & MCP instructions into system prompt channel cleanly', () => {
    const skillChip = buildSkillChip({
      id: 's1',
      slug: 'learn',
      name: 'Learn',
      summary: 'Capture reusable lessons',
      contentMarkdown: '# Learn Rules\n- Extract durable facts.',
    });
    const mcpChip = buildMcpToolChip(
      {
        name: 'mateone_echo',
        description: 'Echo test payload',
        inputSchema: { type: 'object', properties: { message: { type: 'string' } } },
      },
      'http://127.0.0.1:18084',
    );
    const prompt = buildSkillAndMcpSystemPrompt([skillChip, mcpChip], 'http://127.0.0.1:18084');
    expect(prompt).toContain('[ATTACHED SKILLS]');
    expect(prompt).toContain('### Skill /learn');
    expect(prompt).toContain('[ATTACHED MCP CONTEXT]');
    expect(prompt).toContain('http://127.0.0.1:18084/v1/tools/call');
    expect(prompt).toContain('mateone_echo');

    const merged = mergeSystemPrompts('Base rules', undefined, prompt, 'Base rules');
    expect(merged?.match(/Base rules/g)?.length).toBe(1);
  });
});
