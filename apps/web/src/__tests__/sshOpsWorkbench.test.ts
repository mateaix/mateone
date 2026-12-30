import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bytesToBase64,
  computeReconnectDelayMs,
  findLatestSnapshotIndex,
  normalizePasteText,
  shouldResetReplay,
  trimPendingByteQueue,
} from '../features/ssh/sshPerfUtils';
import { base64ToBytes, base64ToUtf8, sshTransport, utf8ToBase64 } from '../features/ssh/sshTransport';
import { detectClientShortcuts } from '../features/ssh/sshTypes';
import sshHostModalSrc from '../features/ssh/SshHostModal.tsx?raw';
import sshWorkbenchSrc from '../features/ssh/SshOpsWorkbenchView.tsx?raw';
import sshRemoteHostsSrc from '../features/ssh/SshRemoteHostsPanel.tsx?raw';
import sshTerminalSrc from '../features/ssh/SshTerminalPane.tsx?raw';
import sftpLocalPaneSrc from '../features/ssh/SftpLocalPane.tsx?raw';
import sftpWorkspaceSrc from '../features/ssh/SshSftpWorkspace.tsx?raw';
import opsContainersSrc from '../features/workbench/OpsContainersPanel.tsx?raw';
import apiRunnerSrc from '../features/workbench/ApiRequestRunnerPanel.tsx?raw';
import jsonHighlighterSrc from '../features/workbench/JsonSyntaxHighlighter.tsx?raw';
import sshMonitorSrc from '../features/ssh/SshHostMonitorPanel.tsx?raw';
import {
  defaultSystemLogPath,
  isVirtualMount,
  loadHealthTone,
} from '../features/ssh/SshHostMonitorPanel';
import appTsxSrc from '../App.tsx?raw';
import {
  buildSshContainerLogPrompt,
  buildSshHostDiagnosePrompt,
  buildSshRemoteFilePrompt,
  buildSshTerminalSelectionPrompt,
} from '../features/ssh/sshChatPrompts';

describe('SSH Ops Workbench utilities & transport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('roundtrips UTF-8 base64 across ASCII, Chinese, emoji, and ANSI escapes', () => {
    const samples = [
      'uname -a && uptime',
      '运维巡检：系统负载正常',
      'Deploy done ✅🚀',
      '\x1b[31mERROR:\x1b[0m permission denied\r\n',
    ];
    for (const s of samples) {
      expect(base64ToUtf8(utf8ToBase64(s))).toBe(s);
    }
  });

  it('detects platform shortcuts accurately for macOS vs Windows/Linux', () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
    });
    const mac = detectClientShortcuts();
    expect(mac.copy).toBe('⌘C');
    expect(mac.paste).toBe('⌘V');
    expect(mac.search).toBe('⌘F');
    expect(mac.saveFile).toBe('⌘S');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    });
    const win = detectClientShortcuts();
    expect(win.copy).toBe('Ctrl+Shift+C');
    expect(win.paste).toBe('Ctrl+Shift+V');
    expect(win.search).toBe('Ctrl+Shift+F');
    expect(win.saveFile).toBe('Ctrl+S');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: origNav,
    });
  });

  it('routes sshTransport HTTP requests cleanly and propagates errors', async () => {
    const mockFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/v1/ssh/hosts') && !init?.method) {
        return new Response(JSON.stringify([{ id: 'h1', name: 'Prod' }]), { status: 200 });
      }
      if (target.endsWith('/v1/ssh/reviews') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'r1', status: 'pending_review' }), { status: 201 });
      }
      if (target.endsWith('/v1/ssh/reviews/r1/decide') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'r1', status: 'rejected' }), { status: 200 });
      }
      if (target.includes('/v1/ssh/audit?hostId=h1&riskLevel=high&search=sshd')) {
        return new Response(JSON.stringify([{ id: 'a1' }]), { status: 200 });
      }
      if (target.endsWith('/v1/ssh/recordings')) {
        return new Response(JSON.stringify([{ sessionId: 's1' }]), { status: 200 });
      }
      return new Response('boom', { status: 500 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const hosts = await sshTransport.listHosts();
    expect(hosts[0].id).toBe('h1');

    const proposed = await sshTransport.proposeReview(['h1'], 'Stop sshd', 'systemctl stop sshd');
    expect(proposed.id).toBe('r1');
    const proposeCall = mockFetch.mock.calls.find((c) => String(c[0]).endsWith('/v1/ssh/reviews'));
    expect(proposeCall?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(proposeCall?.[1]?.body))).toMatchObject({
      hostIds: ['h1'],
      title: 'Stop sshd',
      command: 'systemctl stop sshd',
    });

    const decided = await sshTransport.decideReview('r1', { action: 'reject', note: 'no' });
    expect(decided.status).toBe('rejected');

    const audits = await sshTransport.queryAudit({ hostId: 'h1', riskLevel: 'high', search: 'sshd' });
    expect(audits).toHaveLength(1);

    const recs = await sshTransport.listRecordings();
    expect(recs[0].sessionId).toBe('s1');

    await expect(sshTransport.deleteHost('missing')).rejects.toThrow(/boom/);
  });

  it('decodes split multi-byte UTF-8 sequences cleanly across batches', () => {
    const original = '运维监控正常✓';
    const raw = new TextEncoder().encode(original);
    // Split right inside a 3-byte Chinese character
    const partA = raw.subarray(0, 4);
    const partB = raw.subarray(4);
    const dec = new TextDecoder('utf-8', { fatal: false });
    const out =
      dec.decode(base64ToBytes(bytesToBase64(partA)), { stream: true }) +
      dec.decode(base64ToBytes(bytesToBase64(partB)), { stream: false });
    expect(out).toBe(original);
    expect(out).not.toContain('\uFFFD');
  });

  it('normalizes pasted CRLF/LF newlines and caps reconnect backoff', () => {
    expect(normalizePasteText('ls -la\r\npwd\nwhoami')).toBe('ls -la\rpwd\rwhoami');
    expect(computeReconnectDelayMs(1)).toBe(1000);
    expect(computeReconnectDelayMs(2)).toBe(2000);
    expect(computeReconnectDelayMs(4)).toBe(8000);
    expect(computeReconnectDelayMs(9)).toBe(8000);
  });

  it('supports O(1) incremental replay cursor checks and bounded render queues', () => {
    const events = [
      { type: 'data' as const, time: 0.1, data: 'a' },
      { type: 'snapshot' as const, time: 1.0, cols: 80, rows: 24, data: 's1' },
      { type: 'data' as const, time: 1.5, data: 'b' },
      { type: 'snapshot' as const, time: 3.0, cols: 100, rows: 30, data: 's2' },
    ];
    expect(findLatestSnapshotIndex(events, 0.5)).toBe(-1);
    expect(findLatestSnapshotIndex(events, 2.2)).toBe(1);
    expect(findLatestSnapshotIndex(events, 3.0)).toBe(3);

    expect(shouldResetReplay(-1, 0.1)).toBe(true);
    expect(shouldResetReplay(1.0, 1.2)).toBe(false);
    expect(shouldResetReplay(2.0, 1.0)).toBe(true);
    expect(shouldResetReplay(1.0, 4.0)).toBe(true);

    const queue = [new Uint8Array(60), new Uint8Array(60), new Uint8Array(40)];
    const res = trimPendingByteQueue(queue, 160, 100);
    expect(res.droppedChunks).toBe(1);
    expect(res.totalBytes).toBe(100);
    expect(queue).toHaveLength(2);
  });

  it('supports draft SSH connection testing and aborts opening fake terminal on connect failure', async () => {
    expect(sshHostModalSrc).toContain('testDraftHost');
    expect(sshHostModalSrc).toContain('测试连接');
    expect(sshHostModalSrc).toContain('ssh-host-test-result');
    expect(sshWorkbenchSrc).toMatch(/catch \(e\)[\s\S]{0,220}return;\s*\}\s*\}\s*openTermTab/);

    const mockFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/v1/ssh/hosts/test-draft') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        if (body.hostname === 'bad.host') {
          return new Response(JSON.stringify({ error: 'SSH handshake/banner failed on bad.host:22' }), {
            status: 502,
          });
        }
        return new Response(
          JSON.stringify({ ok: true, latencyMs: 18, message: 'Connected to root@good.host:22 (18 ms)' }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 500 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const okRes = await sshTransport.testDraftHost({
      name: 'good',
      hostname: 'good.host',
      port: 22,
      username: 'root',
      authMethod: 'password',
      passwordSecret: 'pw',
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.latencyMs).toBe(18);

    await expect(
      sshTransport.testDraftHost({
        name: 'bad',
        hostname: 'bad.host',
        port: 22,
        username: 'root',
        authMethod: 'agent',
      }),
    ).rejects.toThrow(/SSH handshake\/banner failed/);
  });

  it('supports dual-pane SFTP local fs browsing, streaming transfers, and inline file ops', async () => {
    expect(sftpLocalPaneSrc).toContain('sftp-local-pane');
    expect(sftpLocalPaneSrc).toContain('sftp-local-batch-upload');
    expect(sftpLocalPaneSrc).not.toContain('--mo-bg-app');

    expect(sftpWorkspaceSrc).toContain('sftp-dual-toggle');
    expect(sftpWorkspaceSrc).toContain('sftp-transfer-bar');
    expect(sftpWorkspaceSrc).toContain('sftp-remote-batch-download');
    expect(sftpWorkspaceSrc).toContain('sftp-mkdir-input');
    expect(sftpWorkspaceSrc).toContain('sftp-rename-input');
    expect(sftpWorkspaceSrc).toContain('sftp-truncated-warn');
    expect(sftpWorkspaceSrc).not.toContain('window.prompt');
    expect(sftpWorkspaceSrc).not.toContain('--mo-bg-app');

    const mockFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/v1/ssh/local-fs/list') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            cwd: '/tmp',
            parent: '/',
            home: '/Users/demo',
            shortcuts: [{ label: '主目录', path: '/Users/demo' }],
            entries: [{ name: 'a.sh', path: '/tmp/a.sh', isDir: false, size: 12 }],
          }),
          { status: 200 },
        );
      }
      if (target.endsWith('/v1/ssh/local-fs/mkdir') && init?.method === 'POST') {
        return new Response(JSON.stringify({ path: '/tmp/newdir' }), { status: 200 });
      }
      if (target.endsWith('/v1/ssh/sftp/upload-local') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            localPath: '/tmp/a.sh',
            remotePath: '/opt/a.sh',
            fileName: 'a.sh',
            bytes: 12,
            sha256: 'abc',
          }),
          { status: 200 },
        );
      }
      if (target.endsWith('/v1/ssh/sftp/download-local') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            localPath: '/tmp/b.log',
            remotePath: '/var/log/b.log',
            fileName: 'b.log',
            bytes: 100,
            sha256: 'def',
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: 'bad request' }), { status: 400 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const listing = await sshTransport.localFsList('/tmp');
    expect(listing.cwd).toBe('/tmp');
    expect(listing.entries[0].name).toBe('a.sh');

    const created = await sshTransport.localFsMkdir('/tmp', 'newdir');
    expect(created).toBe('/tmp/newdir');

    const up = await sshTransport.sftpUploadLocal('h1', '/tmp/a.sh', '/opt');
    expect(up.remotePath).toBe('/opt/a.sh');
    expect(up.bytes).toBe(12);

    const dl = await sshTransport.sftpDownloadLocal('h1', '/var/log/b.log', '/tmp');
    expect(dl.localPath).toBe('/tmp/b.log');
    expect(dl.bytes).toBe(100);
  });

  it('aligns SSH workbench header/full-bleed layout and builds safe AI chat prompts across terminal, SFTP, hosts, and containers', () => {
    const sampleHost = {
      id: 'h_prod_1',
      name: 'prod-web-01',
      group: 'prod',
      tags: [],
      hostname: '10.0.1.10',
      port: 22,
      username: 'deploy',
      authMethod: 'private-key' as const,
      hasPasswordSecret: false,
      hasPrivateKeySecret: true,
      hasPassphraseSecret: false,
      portForwards: [],
      keepaliveSecs: 30,
      connectTimeoutSecs: 15,
      strictHostKey: true,
      envVars: {},
      status: 'connected' as const,
      source: 'manual',
      notes: '',
      createdAtMs: 0,
      updatedAtMs: 0,
    };

    const diag = buildSshHostDiagnosePrompt(sampleHost);
    expect(diag).toContain('prod-web-01');
    expect(diag).toContain('deploy@10.0.1.10:22');
    expect(diag).toContain('h_prod_1');

    const customDiag = buildSshHostDiagnosePrompt(sampleHost, '检查 nginx 502');
    expect(customDiag).toContain('检查 nginx 502');
    expect(customDiag).toContain('ssh_review');

    const termPrompt = buildSshTerminalSelectionPrompt({
      hostLabel: 'prod-web-01',
      hostId: 'h_prod_1',
      snippet: 'echo ```boom```',
      action: 'custom',
      customQuestion: 'Why did this exit 1?',
    });
    expect(termPrompt).toContain('Why did this exit 1?');
    expect(termPrompt).toContain('````text');
    expect(termPrompt).toContain('prod-web-01');

    const filePrompt = buildSshRemoteFilePrompt({
      hostLabel: 'prod-web-01',
      hostId: 'h_prod_1',
      remotePath: '/etc/nginx/nginx.conf',
      snippet: 'worker_processes auto;',
      isSelection: true,
    });
    expect(filePrompt).toContain('/etc/nginx/nginx.conf');
    expect(filePrompt).toContain('选中片段');

    const logPrompt = buildSshContainerLogPrompt({
      title: 'Docker · api',
      output: 'OOMKilled',
    });
    expect(logPrompt).toContain('Docker · api');
    expect(logPrompt).toContain('OOMKilled');

    expect(appTsxSrc).toContain("section === 'ssh'");
    expect(sshWorkbenchSrc).toContain('UiWorkbenchShell');
    expect(sshWorkbenchSrc).toContain('ssh-workbench-header');
    expect(sshWorkbenchSrc).toContain('ssh-header-ai-diagnose');
    expect(sshWorkbenchSrc).toContain('ssh-nl-ask-bar');
    expect(sshWorkbenchSrc).toContain('inHostContext');
    expect(sshWorkbenchSrc).toContain('ssh-back-to-hosts');
    expect(sshWorkbenchSrc).toContain('terminalInFullSftp');
    expect(sshWorkbenchSrc).toContain('filesTerminalOpen');
    expect(sshWorkbenchSrc).toContain('ssh-terminal-resize-handle');
    expect(sshWorkbenchSrc).toContain('ssh-hide-docked-terminal');
    expect(sshWorkbenchSrc).toContain('ssh-split-mode-toggle');
    expect(sshWorkbenchSrc).toContain('order-1 ring-1');
    expect(sshWorkbenchSrc).toContain("'order-2'");
    expect(sshWorkbenchSrc).not.toContain('--mo-bg-app');
    expect(apiRunnerSrc).toContain('api-format-request-json');
    expect(jsonHighlighterSrc).toContain('json-fold-all');
    expect(jsonHighlighterSrc).toContain('json-search-input');

    // Host Monitor polish helpers & controls
    expect(isVirtualMount({ filesystem: 'tmpfs', mountPoint: '/run' })).toBe(true);
    expect(isVirtualMount({ filesystem: 'efivarfs', mountPoint: '/sys/firmware/efi/efivars' })).toBe(true);
    expect(isVirtualMount({ filesystem: 'devtmpfs', mountPoint: '/dev' })).toBe(true);
    expect(isVirtualMount({ filesystem: '/dev/vda1', mountPoint: '/' })).toBe(false);
    expect(isVirtualMount({ filesystem: '/dev/vdb1', mountPoint: '/data' })).toBe(false);
    expect(defaultSystemLogPath('Alibaba Cloud Linux 4.0.7')).toBe('/var/log/messages');
    expect(defaultSystemLogPath('Ubuntu 24.04 LTS')).toBe('/var/log/syslog');
    expect(loadHealthTone(0.32, 2)).toBe('ok');
    expect(loadHealthTone(1.5, 2)).toBe('warn');
    expect(loadHealthTone(2.4, 2)).toBe('critical');
    expect(sshMonitorSrc).toContain('ssh-monitor-autorefresh');
    expect(sshMonitorSrc).toContain('ssh-monitor-toggle-mounts');
    expect(sshMonitorSrc).toContain('ssh-monitor-service-start');
    expect(sshMonitorSrc).toContain('ssh-monitor-container-logs');
    expect(sshMonitorSrc).toContain('ssh-monitor-log-ai');
    expect(sshMonitorSrc).toContain('ssh-monitor-connect-btn');
    expect(sshMonitorSrc).not.toContain('--mo-bg-app');

    expect(sshTerminalSrc).toContain('ssh-term-ai-selection-bar');
    expect(sshTerminalSrc).toContain('ssh-term-send-recent-ai');
    expect(sshTerminalSrc).toContain('ssh-term-selection-troubleshoot');
    expect(sftpWorkspaceSrc).toContain('sftp-editor-ask-ai');
    expect(sftpWorkspaceSrc).toContain('sftp-toggle-terminal');
    expect(sftpWorkspaceSrc).toContain('sftp-close-btn');
    expect(sshRemoteHostsSrc).toContain('ssh-host-ask-ai');
    expect(sshRemoteHostsSrc).toContain('ssh-remote-enter-btn');
    expect(sshRemoteHostsSrc).not.toContain('--mo-bg-app');
    expect(opsContainersSrc).toContain('ops-containers-ask-ai');
  });
});
