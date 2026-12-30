import { describe, expect, it } from 'vitest';
import appSrc from '../../../App.tsx?raw';
import memoryViewSrc from '../MemoryView.tsx?raw';
import localStoreSrc from '../../../lib/localMemoryStore.ts?raw';

describe('Knowledge Vault MemoryView integration', () => {
  it('mounts MemoryView full-bleed inside UiWorkbenchShell with Vault, Graph, and Retrieve panels', () => {
    expect(appSrc).toContain("'memory'");
    expect(memoryViewSrc).toContain('UiWorkbenchShell');
    expect(memoryViewSrc).toContain('MemoryGraphCanvas');
    expect(memoryViewSrc).toContain('MemoryRetrievePanel');
    expect(memoryViewSrc).toContain('memory-sync-vault-btn');
    expect(memoryViewSrc).not.toContain('--mo-bg-app');
  });

  it('exposes Vault sync, PPR graph, hybrid retrieve, feedback, and evolution APIs', () => {
    expect(localStoreSrc).toContain('/v1/memory/vault/sync');
    expect(localStoreSrc).toContain('/v1/memory/vault/graph');
    expect(localStoreSrc).toContain('/v1/memory/retrieve');
    expect(localStoreSrc).toContain('/feedback');
    expect(localStoreSrc).toContain('/v1/memory/evolve');
    expect(localStoreSrc).toContain('/resolve-evolution');
  });
});
