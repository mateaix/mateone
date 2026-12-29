import { getConnectionConfig } from '../../lib/connection';
import { base64ToBytes, bytesToBase64 } from './sshPerfUtils';
import type {
  BatchHostResult,
  CommandAuditEntry,
  DeploymentProbeResult,
  ExecOutput,
  HostKeyRecord,
  HostMetrics,
  LocalFsListing,
  LocalSshKeyInfo,
  LocalSshKeysSnapshot,
  PtyStreamBatch,
  RecordingPlayback,
  RemoteFileContent,
  RemoteFileEntry,
  ReviewDecision,
  ReviewProposal,
  ScriptExecResult,
  ServiceAction,
  SessionRecordingMeta,
  SftpTransferProgress,
  SftpTransferResult,
  SshConfigSyncResult,
  SshHostAsset,
  SshTestResult,
  UpsertHostRequest,
} from './sshTypes';

interface TauriInvokeInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  transformCallback: (cb: (msg: unknown) => void, once?: boolean) => number;
}

function getTauriInternals(): TauriInvokeInternals | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __TAURI_INTERNALS__?: TauriInvokeInternals };
  return w.__TAURI_INTERNALS__?.invoke ? w.__TAURI_INTERNALS__ : null;
}

function runtimeBaseUrl(): string {
  return getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
}

function runtimeWsUrl(path: string): string {
  const http = runtimeBaseUrl();
  const ws = http.replace(/^http/i, 'ws');
  return `${ws}${path}`;
}

export function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export function base64ToUtf8(b64: string): string {
  return new TextDecoder().decode(base64ToBytes(b64));
}

export { base64ToBytes };

async function httpJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${runtimeBaseUrl()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    let message = txt;
    if (txt) {
      try {
        const parsed = JSON.parse(txt) as { error?: unknown; message?: unknown };
        if (typeof parsed.error === 'string' && parsed.error.trim()) {
          message = parsed.error.trim();
        } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
          message = parsed.message.trim();
        }
      } catch {
        // keep plain text body
      }
    }
    throw new Error(message || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

let runtimeHealthCache: { ok: boolean; checkedAtMs: number } = { ok: false, checkedAtMs: 0 };

async function shouldUseSharedRuntime(): Promise<boolean> {
  if (!getTauriInternals()) return true;
  const now = Date.now();
  if (now - runtimeHealthCache.checkedAtMs < 5000) {
    return runtimeHealthCache.ok;
  }
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 800);
  try {
    const res = await fetch(`${runtimeBaseUrl()}/health`, { signal: ctrl.signal });
    runtimeHealthCache = { ok: res.ok, checkedAtMs: now };
  } catch {
    runtimeHealthCache = { ok: false, checkedAtMs: now };
  } finally {
    window.clearTimeout(timer);
  }
  return runtimeHealthCache.ok;
}

export const sshTransport = {
  isDesktopTauri(): boolean {
    return getTauriInternals() !== null;
  },

  async listHosts(): Promise<SshHostAsset[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<SshHostAsset[]>('ssh_list_hosts');
    return httpJson<SshHostAsset[]>('/v1/ssh/hosts');
  },

  async upsertHost(req: UpsertHostRequest): Promise<SshHostAsset> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<SshHostAsset>('ssh_upsert_host', { req });
    return httpJson<SshHostAsset>('/v1/ssh/hosts', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async deleteHost(hostId: string): Promise<boolean> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<boolean>('ssh_delete_host', { hostId });
    const res = await httpJson<{ deleted: boolean }>(`/v1/ssh/hosts/${encodeURIComponent(hostId)}`, {
      method: 'DELETE',
    });
    return res.deleted;
  },

  async importSshConfig(configText: string): Promise<SshHostAsset[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<SshHostAsset[]>('ssh_import_ssh_config', { configText });
    return httpJson<SshHostAsset[]>('/v1/ssh/hosts/import', {
      method: 'POST',
      body: JSON.stringify({ configText }),
    });
  },

  async syncLocalSshConfig(): Promise<SshConfigSyncResult> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<SshConfigSyncResult>('ssh_sync_local_config');
    }
    return httpJson<SshConfigSyncResult>('/v1/ssh/hosts/sync-local', {
      method: 'POST',
    });
  },

  async listLocalKeys(): Promise<LocalSshKeysSnapshot> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<LocalSshKeysSnapshot>('ssh_list_local_keys');
    }
    return httpJson<LocalSshKeysSnapshot>('/v1/ssh/keys');
  },

  async generateLocalKey(name?: string, passphrase?: string): Promise<LocalSshKeyInfo> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<LocalSshKeyInfo>('ssh_generate_local_key', {
        name: name ?? null,
        passphrase: passphrase ?? null,
      });
    }
    return httpJson<LocalSshKeyInfo>('/v1/ssh/keys/generate', {
      method: 'POST',
      body: JSON.stringify({ name: name || undefined, passphrase: passphrase || undefined }),
    });
  },

  async testDraftHost(req: UpsertHostRequest): Promise<SshTestResult> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<SshTestResult>('ssh_test_draft_host', { req });
    }
    return httpJson<SshTestResult>('/v1/ssh/hosts/test-draft', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async connectHost(hostId: string): Promise<SshHostAsset> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<SshHostAsset>('ssh_connect_host', { hostId });
    return httpJson<SshHostAsset>(`/v1/ssh/hosts/${encodeURIComponent(hostId)}/connect`, {
      method: 'POST',
    });
  },

  async disconnectHost(hostId: string): Promise<void> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      await tauri.invoke('ssh_disconnect_host', { hostId });
      return;
    }
    await httpJson(`/v1/ssh/hosts/${encodeURIComponent(hostId)}/disconnect`, {
      method: 'POST',
    });
  },

  async sftpList(hostId: string, path: string): Promise<RemoteFileEntry[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<RemoteFileEntry[]>('ssh_sftp_list', { hostId, path });
    return httpJson<RemoteFileEntry[]>('/v1/ssh/sftp/list', {
      method: 'POST',
      body: JSON.stringify({ hostId, path }),
    });
  },

  async sftpRead(hostId: string, path: string): Promise<RemoteFileContent> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<RemoteFileContent>('ssh_sftp_read', { hostId, path });
    return httpJson<RemoteFileContent>('/v1/ssh/sftp/read', {
      method: 'POST',
      body: JSON.stringify({ hostId, path }),
    });
  },

  async sftpWrite(
    hostId: string,
    path: string,
    content: string,
    normalizeLf = true,
    executable = false,
  ): Promise<void> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      await tauri.invoke('ssh_sftp_write', { hostId, path, content, normalizeLf, executable });
      return;
    }
    await httpJson('/v1/ssh/sftp/write', {
      method: 'POST',
      body: JSON.stringify({ hostId, path, content, normalizeLf, executable }),
    });
  },

  async localFsList(path?: string | null): Promise<LocalFsListing> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<LocalFsListing>('ssh_local_fs_list', { path: path ?? null });
    }
    return httpJson<LocalFsListing>('/v1/ssh/local-fs/list', {
      method: 'POST',
      body: JSON.stringify({ path: path ?? null }),
    });
  },

  async localFsMkdir(parentDir: string, name: string): Promise<string> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<string>('ssh_local_fs_mkdir', { parentDir, name });
    }
    const res = await httpJson<{ path: string }>('/v1/ssh/local-fs/mkdir', {
      method: 'POST',
      body: JSON.stringify({ parentDir, name }),
    });
    return res.path;
  },

  async pickLocalDirectory(): Promise<string | null> {
    const tauri = getTauriInternals();
    if (!tauri) return null;
    try {
      const picked = await tauri.invoke<string | null>('pick_workspace_directory');
      return picked && picked.trim() ? picked.trim() : null;
    } catch {
      return null;
    }
  },

  async sftpUploadLocal(
    hostId: string,
    localPath: string,
    remoteDir: string,
    remoteName?: string,
    transferId?: string,
  ): Promise<SftpTransferResult> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<SftpTransferResult>('ssh_sftp_upload_local', {
        hostId,
        localPath,
        remoteDir,
        remoteName: remoteName ?? null,
        transferId: transferId ?? null,
      });
    }
    return httpJson<SftpTransferResult>('/v1/ssh/sftp/upload-local', {
      method: 'POST',
      body: JSON.stringify({
        hostId,
        localPath,
        remoteDir,
        remoteName: remoteName || undefined,
        transferId: transferId || undefined,
      }),
    });
  },

  async sftpDownloadLocal(
    hostId: string,
    remotePath: string,
    localDir: string,
    transferId?: string,
  ): Promise<SftpTransferResult> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<SftpTransferResult>('ssh_sftp_download_local', {
        hostId,
        remotePath,
        localDir,
        transferId: transferId ?? null,
      });
    }
    return httpJson<SftpTransferResult>('/v1/ssh/sftp/download-local', {
      method: 'POST',
      body: JSON.stringify({
        hostId,
        remotePath,
        localDir,
        transferId: transferId || undefined,
      }),
    });
  },

  async sftpMkdir(hostId: string, path: string): Promise<string> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<string>('ssh_sftp_mkdir', { hostId, path });
    const res = await httpJson<{ path: string }>('/v1/ssh/sftp/mkdir', {
      method: 'POST',
      body: JSON.stringify({ hostId, path }),
    });
    return res.path;
  },

  async sftpRemove(hostId: string, path: string, isDir: boolean): Promise<void> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      await tauri.invoke('ssh_sftp_remove', { hostId, path, isDir });
      return;
    }
    await httpJson('/v1/ssh/sftp/remove', {
      method: 'POST',
      body: JSON.stringify({ hostId, path, isDir }),
    });
  },

  async sftpRename(hostId: string, oldPath: string, newPath: string): Promise<void> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      await tauri.invoke('ssh_sftp_rename', { hostId, oldPath, newPath });
      return;
    }
    await httpJson('/v1/ssh/sftp/rename', {
      method: 'POST',
      body: JSON.stringify({ hostId, oldPath, newPath }),
    });
  },

  async sftpUploadBytes(hostId: string, path: string, bytes: Uint8Array): Promise<number> {
    const dataBase64 = bytesToBase64(bytes);
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<number>('ssh_sftp_upload', { hostId, path, dataBase64 });
    }
    const res = await httpJson<{ bytesWritten: number }>('/v1/ssh/sftp/upload', {
      method: 'POST',
      body: JSON.stringify({ hostId, path, dataBase64 }),
    });
    return res.bytesWritten;
  },

  async sftpDownloadBytes(hostId: string, path: string): Promise<Uint8Array> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      const b64 = await tauri.invoke<string>('ssh_sftp_download', { hostId, path });
      return base64ToBytes(b64);
    }
    const res = await httpJson<{ dataBase64: string }>('/v1/ssh/sftp/download', {
      method: 'POST',
      body: JSON.stringify({ hostId, path }),
    });
    return base64ToBytes(res.dataBase64);
  },

  async listHostKeys(): Promise<HostKeyRecord[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<HostKeyRecord[]>('ssh_list_host_keys');
    }
    return httpJson<HostKeyRecord[]>('/v1/ssh/host-keys');
  },

  async removeHostKey(hostname: string, port: number): Promise<boolean> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<boolean>('ssh_remove_host_key', { hostname, port });
    }
    const res = await httpJson<{ removed: boolean }>('/v1/ssh/host-keys', {
      method: 'DELETE',
      body: JSON.stringify({ hostname, port }),
    });
    return res.removed;
  },

  async tailLogs(req: {
    hostId: string;
    source: 'file' | 'systemd' | 'docker';
    target: string;
    lines?: number;
    grep?: string;
  }): Promise<string> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<string>('ssh_tail_logs', { req });
    }
    const res = await httpJson<{ logs: string }>('/v1/ssh/ops/logs', {
      method: 'POST',
      body: JSON.stringify(req),
    });
    return res.logs;
  },

  async probeContainers(hostId: string): Promise<DeploymentProbeResult> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<DeploymentProbeResult>('ssh_probe_containers', { hostId });
    }
    return httpJson<DeploymentProbeResult>('/v1/ssh/ops/containers', {
      method: 'POST',
      body: JSON.stringify({ hostId }),
    });
  },

  async manageService(
    hostId: string,
    serviceName: string,
    action: ServiceAction,
    reviewId?: string,
  ): Promise<ExecOutput> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<ExecOutput>('ssh_manage_service', {
        hostId,
        serviceName,
        action,
        reviewId: reviewId ?? null,
      });
    }
    return httpJson<ExecOutput>('/v1/ssh/ops/service', {
      method: 'POST',
      body: JSON.stringify({ hostId, serviceName, action, reviewId }),
    });
  },

  async pushExecScript(
    hostId: string,
    scriptContent: string,
    reviewId?: string,
    interpreter = '/bin/sh',
  ): Promise<ScriptExecResult> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<ScriptExecResult>('ssh_push_exec_script', {
        hostId,
        scriptContent,
        interpreter,
        reviewId: reviewId ?? null,
      });
    }
    return httpJson<ScriptExecResult>('/v1/ssh/scripts/exec', {
      method: 'POST',
      body: JSON.stringify({ hostId, scriptContent, interpreter, reviewId }),
    });
  },

  async collectMetrics(hostId: string): Promise<HostMetrics> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<HostMetrics>('ssh_collect_metrics', { hostId });
    return httpJson<HostMetrics>('/v1/ssh/ops/metrics', {
      method: 'POST',
      body: JSON.stringify({ hostId }),
    });
  },

  async batchExec(hostIds: string[], command: string, reviewId?: string): Promise<BatchHostResult[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      return tauri.invoke<BatchHostResult[]>('ssh_batch_exec', {
        hostIds,
        command,
        reviewId: reviewId ?? null,
      });
    }
    return httpJson<BatchHostResult[]>('/v1/ssh/ops/batch', {
      method: 'POST',
      body: JSON.stringify({ hostIds, command, reviewId }),
    });
  },

  async listReviews(): Promise<ReviewProposal[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<ReviewProposal[]>('ssh_review_list');
    return httpJson<ReviewProposal[]>('/v1/ssh/reviews');
  },

  async proposeReview(hostIds: string[], title: string, command: string): Promise<ReviewProposal> {
    const tauri = getTauriInternals();
    const req = { hostIds, actor: 'operator', title, command };
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<ReviewProposal>('ssh_review_propose', { req });
    return httpJson<ReviewProposal>('/v1/ssh/reviews', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async decideReview(reviewId: string, decision: ReviewDecision): Promise<ReviewProposal> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<ReviewProposal>('ssh_review_decide', { reviewId, decision });
    return httpJson<ReviewProposal>(`/v1/ssh/reviews/${encodeURIComponent(reviewId)}/decide`, {
      method: 'POST',
      body: JSON.stringify(decision),
    });
  },

  async queryAudit(params?: { hostId?: string; riskLevel?: string; search?: string }): Promise<CommandAuditEntry[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<CommandAuditEntry[]>('ssh_audit_query', { filter: params ?? {} });
    const qs = new URLSearchParams();
    if (params?.hostId) qs.set('hostId', params.hostId);
    if (params?.riskLevel) qs.set('riskLevel', params.riskLevel);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return httpJson<CommandAuditEntry[]>(`/v1/ssh/audit${suffix}`);
  },

  async exportAuditCsv(params?: { hostId?: string; riskLevel?: string; search?: string }): Promise<string> {
    const qs = new URLSearchParams({ format: 'csv' });
    if (params?.hostId) qs.set('hostId', params.hostId);
    if (params?.riskLevel) qs.set('riskLevel', params.riskLevel);
    if (params?.search) qs.set('search', params.search);
    const res = await fetch(`${runtimeBaseUrl()}/v1/ssh/audit/export?${qs.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  },

  async listRecordings(): Promise<SessionRecordingMeta[]> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<SessionRecordingMeta[]>('ssh_recordings_list');
    return httpJson<SessionRecordingMeta[]>('/v1/ssh/recordings');
  },

  async loadRecording(recordingId: string): Promise<RecordingPlayback> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<RecordingPlayback>('ssh_recording_load', { recordingId });
    return httpJson<RecordingPlayback>(`/v1/ssh/recordings/${encodeURIComponent(recordingId)}`);
  },

  async exportRecordingCast(recordingId: string): Promise<string> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) return tauri.invoke<string>('ssh_recording_export_cast', { recordingId });
    const res = await fetch(
      `${runtimeBaseUrl()}/v1/ssh/recordings/${encodeURIComponent(recordingId)}/cast`,
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  },

  /** Opens a streaming PTY over shared Runtime WebSocket (when healthy) or Tauri v2 Channel. */
  async openPtyStream(opts: {
    hostId: string;
    cols: number;
    rows: number;
    loopback?: boolean;
    onBatch: (batch: PtyStreamBatch) => void;
    onStateChange?: (state: 'connecting' | 'connected' | 'disconnected') => void;
    onClose?: () => void;
  }): Promise<{
    sendInput: (text: string) => void;
    resize: (cols: number, rows: number) => void;
    close: () => void;
  }> {
    const tauri = getTauriInternals();
    if (tauri && !(await shouldUseSharedRuntime())) {
      opts.onStateChange?.('connecting');
      const cbId = tauri.transformCallback((msg) => {
        if (msg && typeof msg === 'object') {
          const maybeEnvelope = msg as { message?: unknown };
          const payload =
            'message' in maybeEnvelope &&
            maybeEnvelope.message &&
            typeof maybeEnvelope.message === 'object'
              ? maybeEnvelope.message
              : msg;
          opts.onBatch(payload as PtyStreamBatch);
        }
      });
      const meta = await tauri.invoke<{ sessionId: string }>('ssh_pty_open', {
        hostId: opts.hostId,
        cols: opts.cols,
        rows: opts.rows,
        loopback: opts.loopback ?? false,
        onEvent: `__CHANNEL__:${cbId}`,
      });
      opts.onStateChange?.('connected');
      return {
        sendInput: (text) => {
          void tauri.invoke('ssh_pty_write', {
            sessionId: meta.sessionId,
            dataBase64: utf8ToBase64(text),
          });
        },
        resize: (cols, rows) => {
          void tauri.invoke('ssh_pty_resize', { sessionId: meta.sessionId, cols, rows });
        },
        close: () => {
          void tauri.invoke('ssh_pty_close', { sessionId: meta.sessionId });
          opts.onStateChange?.('disconnected');
          opts.onClose?.();
        },
      };
    }

    const qs = new URLSearchParams({
      host_id: opts.hostId,
      cols: String(opts.cols),
      rows: String(opts.rows),
      loopback: opts.loopback ? 'true' : 'false',
    });
    opts.onStateChange?.('connecting');
    const ws = new WebSocket(runtimeWsUrl(`/v1/ssh/pty/new/ws?${qs.toString()}`));
    const preOpenQueue: string[] = [];
    let pingTimer: number | null = null;
    const stopPing = () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };
    ws.onopen = () => {
      opts.onStateChange?.('connected');
      while (preOpenQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const queued = preOpenQueue.shift();
        if (queued !== undefined) {
          ws.send(JSON.stringify({ type: 'input', dataBase64: utf8ToBase64(queued) }));
        }
      }
      pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20000);
    };
    ws.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as PtyStreamBatch & { type?: string };
        if (parsed.type === 'pong') return;
        opts.onBatch(parsed);
      } catch {
        // ignore malformed frame
      }
    };
    ws.onclose = () => {
      stopPing();
      preOpenQueue.length = 0;
      opts.onStateChange?.('disconnected');
      opts.onClose?.();
    };
    return {
      sendInput: (text) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'input', dataBase64: utf8ToBase64(text) }));
        } else if (ws.readyState === WebSocket.CONNECTING && preOpenQueue.length < 64) {
          preOpenQueue.push(text);
        }
      },
      resize: (cols, rows) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'resize', cols, rows }));
        }
      },
      close: () => {
        stopPing();
        preOpenQueue.length = 0;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      },
    };
  },

  subscribeEvents(onEvent: (eventName: string, payload: unknown) => void): () => void {
    let es: EventSource | null = null;
    let disposed = false;
    const attach = () => {
      if (disposed) return;
      es = new EventSource(`${runtimeBaseUrl()}/v1/ssh/events`);
      const names = ['ssh:review-pending', 'ssh:review-resolved', 'ssh:host-status', 'ssh:sftp-progress'];
      for (const name of names) {
        es.addEventListener(name, (ev) => {
          try {
            const parsed = JSON.parse((ev as MessageEvent).data) as { payload?: unknown };
            onEvent(name, name === 'ssh:sftp-progress' && parsed && 'payload' in parsed ? parsed.payload : parsed);
          } catch {
            // ignore
          }
        });
      }
    };
    if (getTauriInternals()) {
      void shouldUseSharedRuntime().then((ok) => {
        if (ok) attach();
      });
    } else {
      attach();
    }
    return () => {
      disposed = true;
      es?.close();
    };
  },
};
