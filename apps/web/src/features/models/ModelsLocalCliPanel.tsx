import { Check, Copy, RefreshCw } from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { UiInput, UiSegmentedControl, UiSelect } from '../../components/ui';
import { saveLocalCliPref, type LocalCliPeerPref } from './modelPrefs';
import { ProviderLogo } from './ProviderLogo';
import { ToggleSwitch } from './ModelsViewHelpers';

export function ModelsLocalCliPanel({
  isZh,
  scanningCli,
  onRescanCliPeers,
  cliRegionFilter,
  setCliRegionFilter,
  cliHarnesses,
  filteredCliHarnesses,
  cliPrefs,
  setCliPrefs,
  copiedInstallKind,
  setCopiedInstallKind,
}: {
  isZh: boolean;
  scanningCli: boolean;
  onRescanCliPeers: () => void;
  cliRegionFilter: 'all' | 'domestic' | 'global' | 'installed';
  setCliRegionFilter: (val: 'all' | 'domestic' | 'global' | 'installed') => void;
  cliHarnesses: LocalCliHarnessInfo[];
  filteredCliHarnesses: LocalCliHarnessInfo[];
  cliPrefs: Record<string, LocalCliPeerPref>;
  setCliPrefs: (next: Record<string, LocalCliPeerPref>) => void;
  copiedInstallKind: string | null;
  setCopiedInstallKind: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {isZh ? '本机 CLI 引擎对端 (国内 & 全球 12 款 CLI)' : 'Local CLI Engine Peers (Domestic & Global)'}
          </h2>
          <p className="mt-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {isZh
              ? '支持国内 Kimi Code / Qoder / Qwen Code / CodeBuddy / iFlow / Trae 及全球 Claude Code / Codex / Gemini / Cursor / OpenCode / Pi，可配置默认模型、凭证模式与自定义二进制路径并直接接入对话。'
              : 'Drive domestic (Kimi Code, Qoder, Qwen Code, CodeBuddy, iFlow, Trae) & global CLIs directly via Rust runtime with configurable models and custom binary paths.'}
          </p>
        </div>
        <button
          type="button"
          disabled={scanningCli}
          onClick={onRescanCliPeers}
          className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${scanningCli ? 'animate-spin' : ''}`} />
          <span>{isZh ? '重新扫描本机 CLI' : 'Re-scan Local CLIs'}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <UiSegmentedControl
          value={cliRegionFilter}
          onChange={setCliRegionFilter}
          options={[
            { id: 'all', label: isZh ? '全部' : 'All', count: cliHarnesses.length },
            {
              id: 'installed',
              label: isZh ? '已就绪' : 'Ready',
              count: cliHarnesses.filter((h) => h.available || Boolean(cliPrefs[h.kind]?.customBinaryPath?.trim())).length,
            },
            {
              id: 'domestic',
              label: isZh ? '国内 CLI' : 'Domestic',
              count: cliHarnesses.filter((h) => h.region === 'domestic').length,
            },
            {
              id: 'global',
              label: isZh ? '海外 CLI' : 'Global',
              count: cliHarnesses.filter((h) => h.region !== 'domestic').length,
            },
          ]}
        />
      </div>

      <div className="space-y-2.5">
        {filteredCliHarnesses.map((peer) => {
          const caps = peer.capabilities;
          const pref = cliPrefs[peer.kind] ?? {};
          const hasCustomPath = Boolean(pref.customBinaryPath?.trim());
          const isReady = peer.available || hasCustomPath;
          const chatEnabled = isReady && pref.enabled !== false;
          const modelList = peer.defaultModels ?? [];
          const modelOptions = [
            { value: '', label: isZh ? '自动 (CLI 默认模型)' : 'Auto (CLI Default)' },
            ...modelList.map((m) => ({ value: m, label: m })),
          ];
          if (pref.defaultModel && !modelOptions.some((o) => o.value === pref.defaultModel)) {
            modelOptions.push({ value: pref.defaultModel, label: pref.defaultModel });
          }

          return (
            <div
              key={peer.kind}
              className="rounded-xl border p-4"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-composer-bg)',
                    }}
                  >
                    <ProviderLogo
                      brand={peer.brandKey || peer.kind}
                      label={peer.displayName || peer.kind}
                      size={18}
                    />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {peer.displayName || peer.kind}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          peer.region === 'domestic'
                            ? 'bg-violet-500/15 text-violet-400'
                            : 'bg-sky-500/15 text-sky-400'
                        }`}
                      >
                        {peer.region === 'domestic'
                          ? isZh ? '国内' : 'Domestic'
                          : isZh ? '海外' : 'Global'}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          isReady
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-zinc-500/15 text-zinc-400'
                        }`}
                      >
                        {peer.available
                          ? peer.version || (isZh ? '已安装' : 'Installed')
                          : hasCustomPath
                            ? isZh ? '自定义路径' : 'Custom Path'
                            : isZh ? '未检测到二进制' : 'Not installed'}
                      </span>
                      {isReady && (
                        <span
                          className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                          style={
                            peer.loggedIn
                              ? {
                                  borderColor: 'var(--mo-border-default)',
                                  backgroundColor: 'var(--mo-pill-bg)',
                                  color: 'var(--mo-fg-secondary)',
                                }
                              : {
                                  borderColor: 'color-mix(in srgb, var(--mo-status-warning) 35%, transparent)',
                                  backgroundColor: 'color-mix(in srgb, var(--mo-status-warning) 10%, transparent)',
                                  color: 'var(--mo-status-warning)',
                                }
                          }
                        >
                          {peer.loggedIn
                            ? peer.authSummary || (isZh ? '已登录认证' : 'Authenticated')
                            : isZh ? '未登录 · 需认证' : 'Login Required'}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {peer.vendor ? `${peer.vendor} · ` : ''}
                      {pref.customBinaryPath?.trim() || peer.resolvedPath || `binary: ${peer.binary}`} ·{' '}
                      {peer.protocol || 'stdio'}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? '对话接入' : 'In Chat'}
                  </span>
                  <ToggleSwitch
                    checked={chatEnabled}
                    disabled={!isReady}
                    ariaLabel={`Enable ${peer.displayName || peer.kind} in chat`}
                    onChange={(next) => {
                      setCliPrefs(saveLocalCliPref(peer.kind, { enabled: next }));
                    }}
                  />
                </div>
              </div>

              <div
                className="mt-3 grid gap-2 rounded-lg border p-2.5 sm:grid-cols-3"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                }}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? '默认模型' : 'Default Model'}
                  </div>
                  <UiSelect
                    variant="field"
                    value={pref.defaultModel ?? ''}
                    onChange={(val) => {
                      setCliPrefs(saveLocalCliPref(peer.kind, { defaultModel: val }));
                    }}
                    options={modelOptions}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? '凭证与路由' : 'Credential Mode'}
                  </div>
                  <UiSelect
                    variant="field"
                    value={pref.credentialMode ?? 'native'}
                    onChange={(val) => {
                      setCliPrefs(
                        saveLocalCliPref(peer.kind, {
                          credentialMode: val === 'bridge' ? 'bridge' : 'native',
                        }),
                      );
                    }}
                    options={[
                      { value: 'native', label: isZh ? '原生 CLI 认证' : 'Native CLI Auth' },
                      { value: 'bridge', label: isZh ? 'Bridge 代理转发' : 'MateOne Bridge' },
                    ]}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? '自定义二进制路径 (可选)' : 'Custom Binary Path'}
                  </div>
                  <UiInput
                    value={pref.customBinaryPath ?? ''}
                    onChange={(e) => {
                      setCliPrefs(saveLocalCliPref(peer.kind, { customBinaryPath: e.target.value }));
                    }}
                    placeholder={peer.resolvedPath || `/usr/local/bin/${peer.binary}`}
                    className="h-7 text-[11px] font-mono"
                  />
                </div>
              </div>

              {peer.available && !peer.loggedIn && peer.loginCommand && (
                <div
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                  }}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span style={{ color: 'var(--mo-fg-secondary)' }}>
                      {isZh ? '本地 CLI 未登录，请执行' : 'CLI login required:'}
                    </span>
                    <code
                      className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {peer.loginCommand}
                    </code>
                    <span style={{ color: 'var(--mo-fg-muted)' }}>
                      {isZh ? '（或切换上方凭证模式为 Bridge 代理转发）' : '(or switch Credential Mode above to MateOne Bridge)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const loginKey = `login:${peer.kind}`;
                      void copyTextToClipboard(peer.loginCommand ?? '');
                      setCopiedInstallKind(loginKey);
                      setTimeout(() => setCopiedInstallKind((cur) => (cur === loginKey ? null : cur)), 1500);
                    }}
                    className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {copiedInstallKind === `login:${peer.kind}` ? (
                      <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>
                      {copiedInstallKind === `login:${peer.kind}`
                        ? isZh ? '已复制登录命令' : 'Copied'
                        : isZh ? '复制登录命令' : 'Copy Login'}
                    </span>
                  </button>
                </div>
              )}

              {!peer.available && peer.installHint && (
                <div
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                  }}
                >
                  <code className="truncate font-mono" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {peer.installHint}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(peer.installHint ?? '');
                      setCopiedInstallKind(peer.kind);
                      setTimeout(() => setCopiedInstallKind((cur) => (cur === peer.kind ? null : cur)), 1500);
                    }}
                    className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium"
                    style={{ color: 'var(--mo-accent-primary)' }}
                  >
                    {copiedInstallKind === peer.kind ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>
                      {copiedInstallKind === peer.kind
                        ? isZh ? '已复制安装命令' : 'Copied'
                        : isZh ? '复制安装命令' : 'Copy Install'}
                    </span>
                  </button>
                </div>
              )}

              {caps && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {caps.streaming && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Stream</span>}
                  {caps.tools && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Tools</span>}
                  {caps.resume && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Session Resume</span>}
                  {caps.planMode && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Plan Mode</span>}
                  {caps.worktrees && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Worktree</span>}
                  {caps.customBaseUrl && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Custom Bridge URL</span>}
                  {caps.cancel && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Kill/Cancel</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
