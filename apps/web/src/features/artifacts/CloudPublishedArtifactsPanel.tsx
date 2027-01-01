import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, CloudUpload, History, RefreshCw, RotateCcw } from 'lucide-react';
import {
  isCloudBackendConnected,
  listCloudArtifactRevisions,
  listOwnedCloudArtifacts,
  publishCloudArtifact,
  rollbackCloudArtifact,
  unpublishCloudArtifact,
  type CloudArtifactRevisionView,
  type CloudArtifactView,
} from '../../lib/cloudControlPlaneApi';
import { UiButton, UiInput, UiSelect } from '../../components/ui';

export function CloudPublishedArtifactsPanel() {
  const [open, setOpen] = useState(true);
  const [items, setItems] = useState<CloudArtifactView[]>([]);
  const [revisions, setRevisions] = useState<Record<string, CloudArtifactRevisionView[]>>({});
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'tenant' | 'private'>('unlisted');
  const [passcode, setPasscode] = useState('');
  const [body, setBody] = useState('<h1>MateOne Cloud Artifact</h1>');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const connected = isCloudBackendConnected();

  const loadAll = useCallback(async () => {
    if (!connected) return;
    setBusy(true);
    try {
      setItems(await listOwnedCloudArtifacts());
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to load cloud artifacts');
    } finally {
      setBusy(false);
    }
  }, [connected]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!connected) {
    return null;
  }

  const handlePublish = async () => {
    if (!title.trim() || !body.trim()) return;
    setBusy(true);
    try {
      const res = await publishCloudArtifact({
        slug: slug.trim() || undefined,
        title: title.trim(),
        visibility,
        passcode: passcode.trim() || undefined,
        contentBody: body,
      });
      setNotice(`已发布 v${res.artifact.currentRevision}：${res.publicUrl}`);
      setTitle('');
      setSlug('');
      setPasscode('');
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Publish failed');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRevisions = async (artifactId: string) => {
    if (revisions[artifactId]) {
      setRevisions((prev) => {
        const next = { ...prev };
        delete next[artifactId];
        return next;
      });
      return;
    }
    const revs = await listCloudArtifactRevisions(artifactId);
    setRevisions((prev) => ({ ...prev, [artifactId]: revs }));
  };

  return (
    <section
      data-testid="cloud-artifacts-panel"
      className="mt-4 rounded-2xl border"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-xs font-semibold"
        style={{ color: 'var(--mo-fg-primary)' }}
      >
        <span className="flex items-center gap-2">
          <CloudUpload className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>云端 Artifacts 发布与版本管理 ({items.length})</span>
        </span>
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </button>

      {open && (
        <div className="space-y-3 border-t p-4" style={{ borderColor: 'var(--mo-border-default)' }}>
          {notice && (
            <div
              className="break-all rounded-lg border px-3 py-1.5 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-elevated)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {notice}
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-[1fr_160px_130px_140px]">
            <UiInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="标题（如 周度运维报告）" className="text-xs" />
            <UiInput value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug (可选)" className="font-mono text-xs" />
            <UiSelect
              value={visibility}
              onChange={(v) => setVisibility(v as 'public' | 'unlisted' | 'tenant' | 'private')}
              options={[
                { value: 'public', label: 'public' },
                { value: 'unlisted', label: 'unlisted' },
                { value: 'tenant', label: 'tenant' },
                { value: 'private', label: 'private' },
              ]}
            />
            <UiInput value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="访问口令 (可选)" className="text-xs" />
          </div>

          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={2}
            className="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />

          <div className="flex items-center justify-between gap-2">
            <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void loadAll()}>
              <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </UiButton>
            <UiButton variant="primary" size="sm" disabled={!title.trim() || busy} onClick={() => void handlePublish()}>
              <CloudUpload className="h-3.5 w-3.5" />
              <span>发布到云端</span>
            </UiButton>
          </div>

          {items.length > 0 && (
            <div className="space-y-2 pt-1">
              {items.slice(0, 6).map((a) => (
                <div
                  key={a.id}
                  className="space-y-1.5 rounded-xl border px-3 py-2 text-[11px]"
                  style={{ backgroundColor: 'var(--mo-bg-elevated)', borderColor: 'var(--mo-border-default)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>{a.title}</span>
                      <span className="ml-2 font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                        /{a.slug} · v{a.currentRevision} · {a.visibility} · {a.viewCount} views · {a.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <UiButton variant="secondary" size="sm" onClick={() => void handleToggleRevisions(a.id)}>
                        <History className="h-3 w-3" />
                        <span>版本</span>
                      </UiButton>
                      {a.status === 'published' && (
                        <UiButton
                          variant="secondary"
                          size="sm"
                          onClick={() => void unpublishCloudArtifact(a.id).then(loadAll)}
                        >
                          下线
                        </UiButton>
                      )}
                    </div>
                  </div>
                  {revisions[a.id] && (
                    <div className="flex flex-wrap gap-1.5 border-t pt-1.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      {revisions[a.id].map((rv) => (
                        <UiButton
                          key={rv.id}
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void rollbackCloudArtifact(a.id, rv.revisionNumber).then(async () => {
                              setNotice(`已回滚至 v${rv.revisionNumber}`);
                              await loadAll();
                            })
                          }
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>v{rv.revisionNumber}</span>
                        </UiButton>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
