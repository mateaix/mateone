import { describe, expect, it } from 'vitest';
import drawerSource from '../features/workspace/SessionCollabTeamDrawer.tsx?raw';
import { parseOrcaLaunchParams } from '../features/orca/orcaTypes';

describe('Round 4: Chat-to-Orca escalation & collab drawer CLI readiness', () => {
  it('parses deep-link query params for /orca and rejects placeholder session IDs', () => {
    expect(parseOrcaLaunchParams('?team=team_123')).toEqual({
      teamId: 'team_123',
      newTitle: null,
      sessionId: null,
    });
    expect(parseOrcaLaunchParams('?newTitle=Fix%20Auth&session=loc_abc123')).toEqual({
      teamId: null,
      newTitle: 'Fix Auth',
      sessionId: 'loc_abc123',
    });
    expect(parseOrcaLaunchParams('?newTitle=Draft&session=draft-session')).toEqual({
      teamId: null,
      newTitle: 'Draft',
      sessionId: null,
    });
  });

  it('wires readiness-aware CLI selection and 1-click Orca escalation in SessionCollabTeamDrawer', () => {
    expect(drawerSource).toContain('buildReadyHarnessOptions');
    expect(drawerSource).toContain('pickDefaultReadyHarness');
    expect(drawerSource).toContain('collab-open-orca-btn');
    expect(drawerSource).not.toContain("leadHarness: 'claude-code'");
  });
});
