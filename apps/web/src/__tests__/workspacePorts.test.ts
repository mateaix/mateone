import { describe, expect, it } from 'vitest';
import type { WorkspacePortEntry } from '../lib/engineeringApi';
import { filterWorkspacePorts } from '../features/workspace/WorkspacePortsSection';

const SAMPLE_PORTS: WorkspacePortEntry[] = [
  {
    port: 8082,
    pid: 100,
    processName: 'mateone',
    command: 'mateone daemon',
    bindHost: '127.0.0.1',
    connectHost: '127.0.0.1',
    url: 'http://127.0.0.1:8082',
    inWorkspace: true,
    attribution: 'cwd',
    isMateone: true,
  },
  {
    port: 3000,
    pid: 200,
    processName: 'node',
    command: 'node server.js',
    bindHost: '*',
    connectHost: '127.0.0.1',
    url: 'http://127.0.0.1:3000',
    inWorkspace: false,
    attribution: 'none',
    isMateone: false,
  },
  {
    port: 4173,
    pid: 300,
    processName: 'vite',
    command: 'vite preview',
    bindHost: '127.0.0.1',
    connectHost: '127.0.0.1',
    url: 'http://127.0.0.1:4173',
    inWorkspace: true,
    attribution: 'cwd',
    isMateone: false,
  },
];

describe('filterWorkspacePorts', () => {
  it('ranks workspace dev servers before core ports and external listeners', () => {
    const ordered = filterWorkspacePorts(SAMPLE_PORTS, false);
    expect(ordered.map((p) => p.port)).toEqual([4173, 8082, 3000]);
  });

  it('filters down to workspace-matched listeners when workspaceOnly is enabled', () => {
    const filtered = filterWorkspacePorts(SAMPLE_PORTS, true);
    expect(filtered.map((p) => p.port)).toEqual([4173, 8082]);
  });

  it('returns empty array cleanly when workspaceOnly has no matches', () => {
    const externalOnly = SAMPLE_PORTS.filter((p) => !p.inWorkspace);
    expect(filterWorkspacePorts(externalOnly, true)).toEqual([]);
  });
});
