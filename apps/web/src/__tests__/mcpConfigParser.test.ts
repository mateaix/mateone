import { describe, expect, it } from 'vitest';
import {
  applyGuidedFieldsToCommandAndEnv,
  buildGuidedFieldsForTemplate,
  envRowsToJson,
  parsePastedMcpJson,
} from '../features/marketplace/mcpConfigParser';

describe('mcpConfigParser', () => {
  it('parses Claude Desktop mcpServers JSON with code fences and trailing commas', () => {
    const raw = `\`\`\`json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/My App",],
      "env": { "MODE": "ro", },
    },
    "remote_sse": {
      "url": "https://api.example.com/sse",
      "headers": { "Authorization": "Bearer secret-1" }
    },
    "disabled_item": {
      "command": "npx",
      "args": ["nope"],
      "disabled": true
    }
  }
}
\`\`\``;
    const res = parsePastedMcpJson(raw);
    expect(res.error).toBeUndefined();
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0]).toEqual({
      name: 'filesystem',
      transport: 'stdio',
      endpointOrCommand: 'npx -y @modelcontextprotocol/server-filesystem "/Users/me/My App"',
      env: { MODE: 'ro' },
    });
    expect(res.entries[1]).toEqual({
      name: 'remote_sse',
      transport: 'sse',
      endpointOrCommand: 'https://api.example.com/sse',
      env: { Authorization: 'Bearer secret-1' },
    });
  });

  it('parses wrapped servers, bare map, and single-server objects', () => {
    expect(
      parsePastedMcpJson(JSON.stringify({ servers: { docs: { url: 'https://docs.mcp.io/mcp' } } }))
        .entries[0]?.transport,
    ).toBe('streamable_http');

    expect(
      parsePastedMcpJson(JSON.stringify({ fetch: { command: 'uvx', args: ['mcp-server-fetch'] } }))
        .entries[0]?.endpointOrCommand,
    ).toBe('uvx mcp-server-fetch');

    const single = parsePastedMcpJson(
      JSON.stringify({ name: 'context7', command: 'npx', args: ['-y', '@upstash/context7-mcp'] }),
    );
    expect(single.entries).toHaveLength(1);
    expect(single.entries[0].name).toBe('context7');
  });

  it('returns clear error on invalid JSON or empty entries', () => {
    expect(parsePastedMcpJson('{bad json').error).toBeTruthy();
    expect(parsePastedMcpJson('{"foo": 1}').error).toBeTruthy();
  });

  it('builds guided fields and applies them for GitHub, Filesystem, and Postgres templates', () => {
    const ghFields = buildGuidedFieldsForTemplate({
      id: 'mcp-github',
      name: 'GitHub',
      transport: 'stdio',
      endpointOrCommand: 'npx -y @modelcontextprotocol/server-github',
      envHint: '{"GITHUB_PERSONAL_ACCESS_TOKEN":"ghp_xxx"}',
    });
    expect(ghFields[0].secret).toBe(true);
    const ghApplied = applyGuidedFieldsToCommandAndEnv(
      'npx -y @modelcontextprotocol/server-github',
      ghFields,
      { GITHUB_PERSONAL_ACCESS_TOKEN: 'ghp_live_123' },
    );
    expect(envRowsToJson(ghApplied.envRows)).toBe('{"GITHUB_PERSONAL_ACCESS_TOKEN":"ghp_live_123"}');

    const fsFields = buildGuidedFieldsForTemplate(
      {
        id: 'mcp-filesystem',
        name: 'Filesystem',
        transport: 'stdio',
        endpointOrCommand: 'npx -y @modelcontextprotocol/server-filesystem .',
      },
      '/Users/me/Workspace Dir',
    );
    const fsApplied = applyGuidedFieldsToCommandAndEnv(
      'npx -y @modelcontextprotocol/server-filesystem .',
      fsFields,
      { ROOT_DIR: '/Users/me/Workspace Dir' },
    );
    expect(fsApplied.endpointOrCommand).toBe(
      'npx -y @modelcontextprotocol/server-filesystem "/Users/me/Workspace Dir"',
    );
    expect(envRowsToJson(fsApplied.envRows)).toBeUndefined();
  });
});
