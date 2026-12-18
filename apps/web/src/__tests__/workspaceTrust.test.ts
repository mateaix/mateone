import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllTrustedWorkspaces,
  isWorkspaceTrusted,
  listTrustedWorkspaces,
  needsWorkspaceTrustPrompt,
  normalizeWorkspacePath,
  revokeWorkspaceTrust,
  setWorkspaceTrustEnabled,
  trustWorkspace,
} from '../features/workspace/workspaceTrust';

function installMockLocalStorage(): void {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (k: string) => store.get(k) ?? null,
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      removeItem: (k: string) => {
        store.delete(k);
      },
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
    },
    configurable: true,
    writable: true,
  });
}

describe('workspaceTrust', () => {
  beforeEach(() => {
    installMockLocalStorage();
    localStorage.clear();
  });

  it('normalizes paths and matches exact and descendant workspace folders', () => {
    expect(normalizeWorkspacePath('/Users/mate/project///')).toBe('/Users/mate/project');
    trustWorkspace('/Users/mate/project/');
    expect(isWorkspaceTrusted('/Users/mate/project')).toBe(true);
    expect(isWorkspaceTrusted('/Users/mate/project/packages/app')).toBe(true);
    expect(isWorkspaceTrusted('/Users/mate/project-other')).toBe(false);

    revokeWorkspaceTrust('/Users/mate/project');
    expect(listTrustedWorkspaces()).toHaveLength(0);
  });

  it('requires trust only for non-plan CLI/tool turns in untrusted folders when enabled', () => {
    expect(
      needsWorkspaceTrustPrompt({
        workspaceRoot: '/Users/mate/new-repo',
        isLocalCliOrTool: true,
        permissionMode: 'default',
      }),
    ).toBe(true);

    expect(
      needsWorkspaceTrustPrompt({
        workspaceRoot: '/Users/mate/new-repo',
        isLocalCliOrTool: true,
        permissionMode: 'plan',
      }),
    ).toBe(false);

    expect(
      needsWorkspaceTrustPrompt({
        workspaceRoot: '/Users/mate/new-repo',
        isLocalCliOrTool: false,
        permissionMode: 'default',
      }),
    ).toBe(false);

    setWorkspaceTrustEnabled(false);
    expect(
      needsWorkspaceTrustPrompt({
        workspaceRoot: '/Users/mate/new-repo',
        isLocalCliOrTool: true,
        permissionMode: 'default',
      }),
    ).toBe(false);

    clearAllTrustedWorkspaces();
  });
});
