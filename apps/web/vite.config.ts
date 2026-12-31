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

  const expandHomePath = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '.') return resolveDefaultRoot();
    if (trimmed === '~') return os.homedir();
    if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
      return path.join(os.homedir(), trimmed.slice(2));
    }
    return trimmed;
  };

  const listWindowsDrives = (): Array<{ label: string; path: string }> => {
    if (process.platform !== 'win32') return [];
    const drives: Array<{ label: string; path: string }> = [];
    for (let code = 65; code <= 90; code += 1) {
      const letter = String.fromCharCode(code);
      const root = `${letter}:\\`;
      try {
        if (fs.statSync(root).isDirectory()) {
          drives.push({ label: `${letter}:`, path: root });
        }
      } catch {
        // drive unavailable
      }
    }
    return drives;
  };

  const readJsonBody = (req: import('node:http').IncomingMessage, cb: (body: string) => void) => {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString('utf8');
    });
    req.on('end', () => cb(body));
  };

  return {
    name: 'mateone-local-dir-browser',
    configureServer(server) {
      server.middlewares.use('/__mateone/list-dirs', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        readJsonBody(req, (body) => {
          res.setHeader('Content-Type', 'application/json');
          try {
            const parsed = body.trim()
              ? (JSON.parse(body) as { path?: string | null; show_hidden?: boolean })
              : {};
            const showHidden = Boolean(parsed.show_hidden);
            const target = expandHomePath(parsed.path ?? '');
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
                return {
                  name: d.name,
                  path: fullPath,
                  is_git_repo: isGitRepo,
                  is_symlink: d.isSymbolicLink(),
                };
              })
              .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

            const parent = path.dirname(resolved);
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                current_path: resolved,
                parent_path: parent !== resolved ? parent : null,
                quick_roots: buildQuickRoots(),
                drives: listWindowsDrives(),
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

      server.middlewares.use('/__mateone/mkdir', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        readJsonBody(req, (body) => {
          res.setHeader('Content-Type', 'application/json');
          try {
            const parsed = body.trim()
              ? (JSON.parse(body) as { parent_path?: string; name?: string })
              : {};
            const rawParent = (parsed.parent_path ?? '').trim();
            const rawName = (parsed.name ?? '').trim();
            if (!rawParent || rawParent.includes('\0')) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'parent directory path is required' }));
              return;
            }
            if (
              !rawName ||
              rawName.includes('\0') ||
              rawName.startsWith('/') ||
              rawName.startsWith('\\') ||
              /^[A-Za-z]:/.test(rawName)
            ) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'invalid folder name' }));
              return;
            }
            const segments = rawName.split(/[\\/]+/);
            if (segments.some((s) => !s || s === '.' || s === '..')) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'folder name contains invalid path segment' }));
              return;
            }
            const resolvedParent = path.resolve(expandHomePath(rawParent));
            const parentStat = fs.statSync(resolvedParent);
            if (!parentStat.isDirectory()) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: `Not a directory: ${resolvedParent}` }));
              return;
            }
            const target = path.join(resolvedParent, ...segments);
            const existed = fs.existsSync(target);
            if (existed && !fs.statSync(target).isDirectory()) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: `Path exists and is not a directory: ${target}` }));
              return;
            }
            fs.mkdirSync(target, { recursive: true });
            const realPath = fs.realpathSync(target);
            res.statusCode = 200;
            res.end(JSON.stringify({ path: realPath, created: !existed }));
          } catch (err) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Failed to create directory',
              }),
            );
          }
        });
      });

      server.middlewares.use('/__mateone/stat', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        readJsonBody(req, (body) => {
          res.setHeader('Content-Type', 'application/json');
          try {
            const parsed = body.trim() ? (JSON.parse(body) as { path?: string }) : {};
            const raw = (parsed.path ?? '').trim();
            if (!raw) {
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  path: '',
                  exists: false,
                  is_dir: false,
                  is_git_repo: false,
                  is_symlink: false,
                }),
              );
              return;
            }
            const resolved = path.resolve(expandHomePath(raw));
            let symStat: fs.Stats;
            try {
              symStat = fs.lstatSync(resolved);
            } catch {
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  path: resolved,
                  exists: false,
                  is_dir: false,
                  is_git_repo: false,
                  is_symlink: false,
                }),
              );
              return;
            }
            let isDir = false;
            try {
              isDir = fs.statSync(resolved).isDirectory();
            } catch {
              isDir = false;
            }
            let realPath = resolved;
            try {
              realPath = fs.realpathSync(resolved);
            } catch {
              // keep resolved path for broken symlinks
            }
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                path: realPath,
                exists: true,
                is_dir: isDir,
                is_git_repo: isDir && fs.existsSync(path.join(realPath, '.git')),
                is_symlink: symStat.isSymbolicLink(),
              }),
            );
          } catch (err) {
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                path: '',
                exists: false,
                is_dir: false,
                is_git_repo: false,
                is_symlink: false,
                error: err instanceof Error ? err.message : 'stat failed',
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
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-katex', test: /[\\/]node_modules[\\/](katex|rehype-katex|remark-math)[\\/]/ },
            { name: 'vendor-hljs', test: /[\\/]node_modules[\\/]highlight\.js[\\/]/ },
            {
              name: 'vendor-markdown',
              test: /[\\/]node_modules[\\/](react-markdown|remark-|rehype-|unified|micromark|mdast|hast|unist|vfile)/,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api/': {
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
