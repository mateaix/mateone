import { describe, expect, it } from 'vitest';
import { ENTERPRISE_ROLE_PACKS, isRolePackAlreadyHired } from '../lib/enterpriseP2';
import { buildBotUpsertPayload } from '../features/bots/companionTypes';

describe('Enterprise P2 role packs', () => {
  it('defines 8 cross-role digital employee packs covering product, engineering, and business', () => {
    expect(ENTERPRISE_ROLE_PACKS).toHaveLength(8);
    expect(ENTERPRISE_ROLE_PACKS.map((p) => p.id)).toEqual([
      'fullstack-engineer',
      'arch-lead',
      'ui-designer',
      'pm-prd',
      'qa-lead',
      'sre-aiops',
      'legal-compliance',
      'finance-ops',
    ]);
    const depts = new Set(ENTERPRISE_ROLE_PACKS.map((p) => p.department));
    expect(depts).toEqual(new Set(['product', 'engineering', 'business']));
  });

  it('produces valid bot upsert payloads for every role pack', () => {
    for (const pack of ENTERPRISE_ROLE_PACKS) {
      const payload = buildBotUpsertPayload({
        name: pack.id,
        rolePrompt: pack.rolePrompt,
        systemInstructions: pack.systemInstructions,
        defaultHarness: pack.defaultHarness,
        emoji: pack.emoji,
        color: pack.color,
        permissionPolicy: pack.permissionPolicy,
        starterPrompts: pack.starterPrompts,
      });
      expect(payload.name).toBe(pack.id);
      expect(String(payload.rolePrompt ?? '').length).toBeGreaterThan(10);
      expect(String(payload.systemInstructions ?? '').length).toBeGreaterThan(10);
      expect(String(payload.defaultHarness ?? '').length).toBeGreaterThan(0);
      const avatar = JSON.parse(String(payload.avatarJson ?? '{}')) as { starterPrompts?: string[]; emoji?: string };
      expect(avatar.emoji).toBe(pack.emoji);
      expect(avatar.starterPrompts?.length ?? 0).toBeGreaterThanOrEqual(2);
      const tools = JSON.parse(String(payload.toolsJson ?? '{}')) as { permissionPolicy?: string };
      expect(tools.permissionPolicy).toBe(pack.permissionPolicy);
    }
  });

  it('detects already-hired role packs by localized name or canonical role prompt', () => {
    const legal = ENTERPRISE_ROLE_PACKS.find((p) => p.id === 'legal-compliance')!;
    expect(isRolePackAlreadyHired(legal, '法务合规审查官', ['法务合规审查官'], [])).toBe(true);
    expect(isRolePackAlreadyHired(legal, 'Legal Reviewer', ['Custom Legal Bot'], [legal.rolePrompt])).toBe(true);
    expect(isRolePackAlreadyHired(legal, 'Legal Reviewer', ['Architecture Advisor'], ['System architect'])).toBe(false);
  });
});
