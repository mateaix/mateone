import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:18080';

function parseOptionalPort(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw.trim());
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : undefined;
}

function injectLocalPortsPlugin(): Plugin {
  const hint: Record<string, number> = {};
  const bridgePort = parseOptionalPort(process.env.MATEONE_BRIDGE_PORT);
  const runtimePort = parseOptionalPort(process.env.MATEONE_RUNTIME_PORT);
  const relayPort = parseOptionalPort(process.env.MATEONE_RELAY_PORT);
  const mcpPort = parseOptionalPort(process.env.MATEONE_MCP_PORT);
  if (bridgePort) hint.bridgePort = bridgePort;
  if (runtimePort) hint.runtimePort = runtimePort;
  if (relayPort) hint.relayPort = relayPort;
  if (mcpPort) hint.mcpPort = mcpPort;

  return {
    name: 'mateone-inject-local-ports',
    transformIndexHtml(html) {
      if (Object.keys(hint).length === 0) return html;
      const script = `<script>window.__MATEONE_LOCAL_PORTS__=${JSON.stringify(hint)};</script>`;
      return html.replace('</head>', `${script}</head>`);
    },
  };
}

function localDirectoryBrowserPlugin(): Plugin {
  const resolveDefaultRoot = () => {
    const cwd = process.cwd();
    return fs.existsSync(path.join(cwd, 'rust')) ? cwd : path.resolve(cwd, '../..');
  };

  const buildQuickRoots = () => {
    const home = os.homedir();
    const candidates = [
      { label: 'Home', path: home },
      { label: 'Desktop', path: path.join(home, 'Desktop') },
      { label: 'Documents', path: path.join(home, 'Documents') },
      { label: 'Downloads', path: path.join(home, 'Downloads') },
      { label: 'Codes', path: path.join(home, 'Codes') },
    ];
    return candidates.filter((c) => {
      try {
        return fs.statSync(c.path).isDirectory();
      } catch {
        return false;
      }
    });
  };

  return {
    name: 'mateone-local-dir-browser',
    configureServer(server) {
      server.middlewares.use('/__mateone/list-dirs', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        let body = '';
        req.on('data', (chunk: Buffer) => {
          body += chunk.toString('utf8');
        });
        req.on('end', () => {
          res.setHeader('Content-Type', 'application/json');
          try {
            const parsed = body.trim()
              ? (JSON.parse(body) as { path?: string | null; show_hidden?: boolean })
              : {};
            const showHidden = Boolean(parsed.show_hidden);
            let target = (parsed.path ?? '').trim();
            if (!target || target === '.') {
              target = resolveDefaultRoot();
            } else if (target === '~') {
              target = os.homedir();
            } else if (target.startsWith('~/') || target.startsWith('~\\')) {
              target = path.join(os.homedir(), target.slice(2));
            }
            const resolved = path.resolve(target);
            const stat = fs.statSync(resolved);
            if (!stat.isDirectory()) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: `Not a directory: ${resolved}` }));
              return;
            }
            const dirents = fs.readdirSync(resolved, { withFileTypes: true });
            const entries = dirents
              .filter((d) => {
                if (!showHidden && d.name.startsWith('.')) return false;
                if (d.isDirectory()) return true;
                if (d.isSymbolicLink()) {
                  try {
                    return fs.statSync(path.join(resolved, d.name)).isDirectory();
                  } catch {
                    return false;
                  }
                }
                return false;
              })
              .map((d) => {
                const fullPath = path.join(resolved, d.name);
                const isGitRepo = fs.existsSync(path.join(fullPath, '.git'));
                return { name: d.name, path: fullPath, is_git_repo: isGitRepo };
              })
              .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

            const parent = path.dirname(resolved);
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                current_path: resolved,
                parent_path: parent !== resolved ? parent : null,
                quick_roots: buildQuickRoots(),
                entries,
              }),
            );
          } catch (err) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Failed to read directory',
              }),
            );
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), injectLocalPortsPlugin(), localDirectoryBrowserPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/actuator': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
});
