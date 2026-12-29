import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
import { UiInput, UiModal, UiSelect, UiTextarea } from '../../components/ui';
import { useI18n } from '../../i18n';
import { sshTransport } from './sshTransport';
import { SshKeyManagerModal } from './SshKeyManagerModal';
import type { AuthMethod, HostKeyRecord, PortForwardSpec, SshHostAsset, UpsertHostRequest } from './sshTypes';

export interface SshHostModalProps {
  open: boolean;
  editing: SshHostAsset | null;
  allHosts: SshHostAsset[];
  onClose: () => void;
  onSave: (req: UpsertHostRequest) => Promise<void>;
}

export function SshHostModal({ open, editing, allHosts, onClose, onSave }: SshHostModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [group, setGroup] = useState('Default');
  const [hostname, setHostname] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [authMethod, setAuthMethod] = useState<AuthMethod>('private-key');
  const [identityFile, setIdentityFile] = useState('');
  const [passwordSecret, setPasswordSecret] = useState('');
  const [passphraseSecret, setPassphraseSecret] = useState('');
  const [jumpHostId, setJumpHostId] = useState('');
  const [strictHostKey, setStrictHostKey] = useState(true);
  const [autoConnect, setAutoConnect] = useState(false);
  const [keyPickerOpen, setKeyPickerOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [portForwards, setPortForwards] = useState<PortForwardSpec[]>([]);
  const [knownKey, setKnownKey] = useState<HostKeyRecord | null>(null);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? '');
    setGroup(editing?.group ?? 'Default');
    setHostname(editing?.hostname ?? '');
    setPort(String(editing?.port ?? 22));
    setUsername(editing?.username ?? 'root');
    setAuthMethod(editing?.authMethod ?? 'private-key');
    setIdentityFile(editing?.identityFile ?? '');
    setPasswordSecret('');
    setPassphraseSecret('');
    setJumpHostId(editing?.jumpHostId ?? '');
    setStrictHostKey(editing?.strictHostKey ?? true);
    setAutoConnect(Boolean(editing?.autoConnect));
    setKeyPickerOpen(false);
    setNotes(editing?.notes ?? '');
    setPortForwards(editing?.portForwards ?? []);
    setResetMsg(null);
    setTestResult(null);
    setTesting(false);
    setErrMsg(null);
    if (editing) {
      const targetId = editing.port === 22
        ? editing.hostname.trim().toLowerCase()
        : `[${editing.hostname.trim().toLowerCase()}]:${editing.port}`;
      void sshTransport
        .listHostKeys()
        .then((keys) => {
          setKnownKey(keys.find((k) => k.hostId === targetId) ?? null);
        })
        .catch(() => setKnownKey(null));
    } else {
      setKnownKey(null);
    }
  }, [open, editing]);

  const handleAddForward = () => {
    setPortForwards((prev) => [
      ...prev,
      {
        id: `pf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'local',
        bindHost: '127.0.0.1',
        bindPort: 18080 + prev.length,
        targetHost: '127.0.0.1',
        targetPort: 80,
        autoStart: true,
      },
    ]);
  };

  const handleResetFingerprint = async () => {
    if (!editing) return;
    try {
      await sshTransport.removeHostKey(editing.hostname, editing.port);
      setKnownKey(null);
      setResetMsg(t('ssh.hosts.fingerprintReset'));
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    }
  };

  const jumpOptions = [
    { value: '', label: t('ssh.hosts.jumpNone') },
    ...allHosts
      .filter((h) => h.id !== editing?.id)
      .map((h) => ({ value: h.id, label: `${h.name} (${h.hostname})` })),
  ];

  useEffect(() => {
    setTestResult(null);
  }, [hostname, port, username, authMethod, identityFile, passwordSecret, passphraseSecret, jumpHostId, strictHostKey]);

  const handleTestDraft = async () => {
    if (!hostname.trim() || testing) return;
    setTesting(true);
    setTestResult(null);
    setErrMsg(null);
    try {
      const res = await sshTransport.testDraftHost({
        id: editing?.id,
        name: name.trim() || hostname.trim(),
        group: group.trim() || 'Default',
        hostname: hostname.trim(),
        port: Number(port) || 22,
        username: username.trim() || 'root',
        authMethod,
        identityFile: identityFile.trim() || undefined,
        passwordSecret: passwordSecret || undefined,
        passphraseSecret: passphraseSecret || undefined,
        jumpHostId: jumpHostId || '',
        strictHostKey,
      });
      setTestResult({
        ok: res.ok,
        message: res.message || `连接成功（${res.latencyMs} ms）`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setTestResult({ ok: false, message: `连接失败：${msg}` });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async () => {
    if (!name.trim() || !hostname.trim() || saving) return;
    setSaving(true);
    setErrMsg(null);
    try {
      await onSave({
        id: editing?.id,
        name: name.trim(),
        group: group.trim() || 'Default',
        hostname: hostname.trim(),
        port: Number(port) || 22,
        username: username.trim() || 'root',
        authMethod,
        identityFile: identityFile.trim() || undefined,
        passwordSecret: passwordSecret || undefined,
        passphraseSecret: passphraseSecret || undefined,
        jumpHostId: jumpHostId || '',
        portForwards,
        strictHostKey,
        autoConnect,
        notes: notes.trim(),
      });
      onClose();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? t('ssh.hosts.modalEdit') : t('ssh.hosts.modalAdd')}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            data-testid="ssh-host-test-btn"
            disabled={!hostname.trim() || testing || saving}
            onClick={() => void handleTestDraft()}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>{testing ? '测试中...' : '测试连接'}</span>
          </button>
          <button
            type="button"
            data-testid="ssh-host-save-btn"
            disabled={!name.trim() || !hostname.trim() || saving}
            onClick={() => void handleSubmit()}
            className="h-8 cursor-pointer rounded-full px-4 text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {t('ssh.hosts.save')}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {errMsg && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-400">
            {errMsg}
          </div>
        )}
        {testResult && (
          <div
            data-testid="ssh-host-test-result"
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
              testResult.ok
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span className="min-w-0 flex-1 break-words">{testResult.message}</span>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('ssh.hosts.name')} <span className="text-red-500">*</span>
            </span>
            <UiInput value={name} onChange={(e) => setName(e.target.value)} placeholder="prod-web-01" />
          </label>
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.group')}</span>
            <UiInput value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Production" />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_100px_140px]">
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('ssh.hosts.hostname')} <span className="text-red-500">*</span>
            </span>
            <UiInput value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="10.0.1.12" className="font-mono" />
          </label>
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.port')}</span>
            <UiInput value={port} onChange={(e) => setPort(e.target.value)} className="font-mono" />
          </label>
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.username')}</span>
            <UiInput value={username} onChange={(e) => setUsername(e.target.value)} className="font-mono" />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.authMethod')}</span>
            <UiSelect
              variant="field"
              ariaLabel={t('ssh.hosts.authMethod')}
              value={authMethod}
              onChange={(v) => setAuthMethod(v as AuthMethod)}
              options={[
                { value: 'private-key', label: t('ssh.hosts.authKey') },
                { value: 'password', label: t('ssh.hosts.authPassword') },
                { value: 'agent', label: t('ssh.hosts.authAgent') },
              ]}
            />
          </label>
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.jumpHost')}</span>
            <UiSelect
              variant="field"
              ariaLabel={t('ssh.hosts.jumpHost')}
              value={jumpHostId}
              onChange={setJumpHostId}
              options={jumpOptions}
            />
          </label>
        </div>
        {authMethod === 'password' ? (
          <label className="block space-y-1">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.passwordSecret')}</span>
            <UiInput type="password" value={passwordSecret} onChange={(e) => setPasswordSecret(e.target.value)} placeholder="••••••••" />
          </label>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.identityFile')}</span>
                <button
                  type="button"
                  onClick={() => setKeyPickerOpen(true)}
                  className="cursor-pointer text-[10.5px] font-medium text-sky-600 hover:underline dark:text-sky-400"
                >
                  {t('ssh.keys.pickLocal')}
                </button>
              </div>
              <UiInput value={identityFile} onChange={(e) => setIdentityFile(e.target.value)} placeholder="~/.ssh/id_ed25519" className="font-mono" />
            </label>
            <label className="block space-y-1">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.passphraseSecret')}</span>
              <UiInput type="password" value={passphraseSecret} onChange={(e) => setPassphraseSecret(e.target.value)} placeholder="••••••••" />
            </label>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-5">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={strictHostKey} onChange={(e) => setStrictHostKey(e.target.checked)} />
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.strictHostKey')}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={autoConnect} onChange={(e) => setAutoConnect(e.target.checked)} />
            <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.remote.autoConnect')}</span>
          </label>
        </div>

        {/* Local Port Forwards */}
        <div className="space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('ssh.hosts.portForwards')} ({portForwards.length})
            </span>
            <button
              type="button"
              data-testid="ssh-add-forward-btn"
              onClick={handleAddForward}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10.5px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              <Plus className="h-3 w-3" />
              <span>{t('ssh.hosts.addForward')}</span>
            </button>
          </div>
          {portForwards.map((pf, idx) => (
            <div key={pf.id} className="grid grid-cols-[1fr_76px_1fr_76px_auto] items-center gap-1.5">
              <UiInput
                value={pf.bindHost}
                onChange={(e) =>
                  setPortForwards((prev) => prev.map((it, i) => (i === idx ? { ...it, bindHost: e.target.value } : it)))
                }
                placeholder="127.0.0.1"
                className="h-7 font-mono text-[11px]"
              />
              <UiInput
                value={String(pf.bindPort)}
                onChange={(e) =>
                  setPortForwards((prev) => prev.map((it, i) => (i === idx ? { ...it, bindPort: Number(e.target.value) || 0 } : it)))
                }
                placeholder="8080"
                className="h-7 font-mono text-[11px]"
              />
              <UiInput
                value={pf.targetHost}
                onChange={(e) =>
                  setPortForwards((prev) => prev.map((it, i) => (i === idx ? { ...it, targetHost: e.target.value } : it)))
                }
                placeholder="127.0.0.1"
                className="h-7 font-mono text-[11px]"
              />
              <UiInput
                value={String(pf.targetPort)}
                onChange={(e) =>
                  setPortForwards((prev) => prev.map((it, i) => (i === idx ? { ...it, targetPort: Number(e.target.value) || 0 } : it)))
                }
                placeholder="80"
                className="h-7 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => setPortForwards((prev) => prev.filter((_, i) => i !== idx))}
                aria-label={t('ssh.hosts.delete')}
                className="cursor-pointer rounded p-1 text-red-500/80 hover:bg-red-500/10"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>

        {/* TOFU Host Key Fingerprint */}
        {editing && (knownKey || resetMsg) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span className="truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                {resetMsg || `${knownKey?.algorithm} · ${knownKey?.fingerprintSha256}`}
              </span>
            </div>
            {knownKey && (
              <button
                type="button"
                data-testid="ssh-reset-hostkey-btn"
                onClick={() => void handleResetFingerprint()}
                className="cursor-pointer rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 text-[10.5px] font-medium text-red-500 hover:bg-red-500/20"
              >
                {t('ssh.hosts.resetFingerprint')}
              </button>
            )}
          </div>
        )}
        <label className="block space-y-1">
          <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.hosts.notes')}</span>
          <UiTextarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      <SshKeyManagerModal
        open={keyPickerOpen}
        onClose={() => setKeyPickerOpen(false)}
        targetHost={
          hostname.trim()
            ? { username: username.trim() || 'root', hostname: hostname.trim(), port: Number(port) || 22 }
            : null
        }
        onPickKey={(k) => {
          setIdentityFile(k.privateKeyPath);
          setAuthMethod('private-key');
        }}
      />
    </UiModal>
  );
}
