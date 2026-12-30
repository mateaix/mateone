import { describe, expect, it } from 'vitest';
import shellSrc from '../WorkbenchShell.tsx?raw';
import uiIndexSrc from '../index.ts?raw';
import appTsxSrc from '../../../App.tsx?raw';
import dbDrawerSrc from '../../../features/database/DatabaseConnectorDrawer.tsx?raw';
import sshWorkbenchSrc from '../../../features/ssh/SshOpsWorkbenchView.tsx?raw';
import apiViewSrc from '../../../features/workbench/ApiTestWorkbenchView.tsx?raw';
import artifactsHubSrc from '../../../features/artifacts/ArtifactsView.tsx?raw';

describe('UiWorkbenchShell reusable component', () => {
  it('exports UiWorkbenchShell and centralizes desktop header, ⌘J AI bar, and theme invariants', () => {
    expect(uiIndexSrc).toContain('UiWorkbenchShell');
    expect(shellSrc).toContain('getMainHeaderLeftPaddingClass');
    expect(shellSrc).toContain('useDesktopChrome');
    expect(shellSrc).toContain('ThemeLanguageControls');
    expect(shellSrc).toContain('DesktopWindowControls');
    expect(shellSrc).toContain("e.key.toLowerCase() === 'j'");
    expect(shellSrc).toContain('bodyMode');
    expect(shellSrc).toContain('tabular-nums');
    expect(shellSrc).not.toContain('--mo-bg-app');
  });

  it('registers all full-bleed workbench sections centrally in App.tsx', () => {
    expect(appTsxSrc).toContain('FULL_BLEED_SECTIONS');
    for (const id of ['chat', 'git', 'prs', 'database', 'ssh', 'api-studio', 'artifacts']) {
      expect(appTsxSrc).toContain(`'${id}'`);
    }
    expect(appTsxSrc).toContain('FULL_BLEED_SECTIONS.has(section)');
  });

  it('is adopted by Database, SSH Ops, API & Testing, and Artifacts workbenches', () => {
    for (const src of [dbDrawerSrc, sshWorkbenchSrc, apiViewSrc, artifactsHubSrc]) {
      expect(src).toContain('UiWorkbenchShell');
      expect(src).not.toContain('--mo-bg-app');
    }
  });
});
