import { useEffect, useState } from 'react';
import { Code2, GitCompare, Loader2, Save } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  diffArtifactVersions,
  getArtifactSource,
  publishArtifact,
  type ArtifactMeta,
  type VersionDiffReport,
} from './artifactsApi';

export function ArtifactSourceDiffPanel({
  meta,
  viewedVersion,
  onVersionSaved,
}: {
  meta: ArtifactMeta;
  viewedVersion: number;
  onVersionSaved: (newVersion: number) => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'source' | 'diff'>('source');
  const [files, setFiles] = useState<Record<string, string>>({});
  const [activeFile, setActiveFile] = useState('index.html');
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  // Diff state
  const [fromVer, setFromVer] = useState(() => Math.max(1, viewedVersion - 1));
  const [toVer, setToVer] = useState(viewedVersion);
  const [diff, setDiff] = useState<VersionDiffReport | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  useEffect(() => {
    setToVer(viewedVersion);
    setFromVer(Math.max(1, viewedVersion - 1));
  }, [viewedVersion]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setDirty(false);
    setSaveErr(null);
    void getArtifactSource(meta.id, viewedVersion)
      .then((res) => {
        if (cancelled) return;
        setFiles(res.files);
        const names = Object.keys(res.files);
        const pick = names.includes(activeFile) ? activeFile : names[0] || 'index.html';
        setActiveFile(pick);
        setDraft(res.files[pick] ?? '');
      })
      .catch((e) => {
        if (!cancelled) setSaveErr(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.id, viewedVersion]);

  useEffect(() => {
    if (mode !== 'diff' || meta.versions.length < 2) return;
    let cancelled = false;
    setDiffLoading(true);
    void diffArtifactVersions(meta.id, fromVer, toVer)
      .then((rep) => {
        if (!cancelled) setDiff(rep);
      })
      .catch(() => {
        if (!cancelled) setDiff(null);
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, meta.id, meta.versions.length, fromVer, toVer]);

  const handleSelectFile = (name: string) => {
    setActiveFile(name);
    setDraft(files[name] ?? '');
    setDirty(false);
    setSaveErr(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveErr(null);
    try {
      const payload =
        activeFile === 'index.html'
          ? {
              id: meta.id,
              html: draft,
              label: `Edited ${activeFile}`,
              agent: 'studio-editor',
            }
          : {
              id: meta.id,
              files: {
                [activeFile]: { mode: 'text' as const, content: draft },
              },
              label: `Edited ${activeFile}`,
              agent: 'studio-editor',
            };
      const res = await publishArtifact(payload);
      setDirty(false);
      onVersionSaved(res.version.version);
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const fileNames = Object.keys(files).sort((a, b) =>
    a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b),
  );

  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--mo-border-default)' }}>
          <button
            type="button"
            onClick={() => setMode('source')}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: mode === 'source' ? 'var(--mo-send-bg)' : 'transparent',
              color: mode === 'source' ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
            }}
          >
            <Code2 className="h-3 w-3" />
            <span>{t('artifacts.studio.source')}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('diff')}
            disabled={meta.versions.length < 2}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium disabled:opacity-40"
            style={{
              backgroundColor: mode === 'diff' ? 'var(--mo-send-bg)' : 'transparent',
              color: mode === 'diff' ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
            }}
          >
            <GitCompare className="h-3 w-3" />
            <span>{t('artifacts.studio.diff')}</span>
          </button>
        </div>

        {mode === 'source' && (
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
            <span>{t('artifacts.studio.saveNewVersion')}</span>
          </button>
        )}
      </div>

      {mode === 'source' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            className="flex items-center gap-1 overflow-x-auto border-b px-2 py-1.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            {fileNames.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => handleSelectFile(name)}
                className="shrink-0 cursor-pointer rounded-md px-2 py-1 font-mono text-[11px]"
                style={{
                  backgroundColor: name === activeFile ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: name === activeFile ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {name}
              </button>
            ))}
          </div>
          {saveErr && (
            <div
              className="border-b px-3 py-1.5 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-diff-error-bg)',
                borderColor: 'var(--mo-diff-error-border)',
                color: 'var(--mo-diff-error-fg)',
              }}
            >
              {saveErr}
            </div>
          )}
          {loading ? (
            <div className="flex flex-1 items-center justify-center">
              <Loader2 className="h-4 w-4 animate-spin opacity-60" />
            </div>
          ) : (
            <textarea
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setDirty(e.target.value !== (files[activeFile] ?? ''));
              }}
              spellCheck={false}
              className="min-h-0 flex-1 resize-none border-0 bg-transparent p-3 font-mono text-[11.5px] leading-relaxed outline-none"
              style={{ color: 'var(--mo-fg-primary)' }}
            />
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            className="flex items-center gap-2 border-b px-3 py-2 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            <select
              value={fromVer}
              onChange={(e) => setFromVer(Number(e.target.value))}
              className="rounded-md border px-1.5 py-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {meta.versions.map((v) => (
                <option key={v.version} value={v.version}>
                  v{v.version}
                </option>
              ))}
            </select>
            <span>→</span>
            <select
              value={toVer}
              onChange={(e) => setToVer(Number(e.target.value))}
              className="rounded-md border px-1.5 py-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {meta.versions.map((v) => (
                <option key={v.version} value={v.version}>
                  v{v.version}
                </option>
              ))}
            </select>
            {diff && (
              <span className="ml-auto font-mono">
                <span style={{ color: 'var(--mo-diff-add-fg)' }}>+{diff.totalAdded}</span>{' '}
                <span style={{ color: 'var(--mo-diff-del-fg)' }}>-{diff.totalRemoved}</span>
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {diffLoading ? (
              <div className="flex h-32 items-center justify-center">
                <Loader2 className="h-4 w-4 animate-spin opacity-60" />
              </div>
            ) : !diff || diff.files.length === 0 ? (
              <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('artifacts.studio.noDiff')}
              </div>
            ) : (
              <div className="space-y-3">
                {diff.files.map((f) => (
                  <div
                    key={f.path}
                    className="overflow-hidden rounded-lg border"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <div
                      className="flex items-center justify-between border-b px-2.5 py-1.5 font-mono text-[11px]"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <span>{f.path}</span>
                      <span className="uppercase opacity-70">{f.status}</span>
                    </div>
                    {f.lines.length > 0 && (
                      <div className="max-h-72 overflow-auto font-mono text-[10.5px] leading-5">
                        {f.lines.map((line, i) => (
                          <div
                            key={i}
                            className="flex whitespace-pre px-2"
                            style={{
                              backgroundColor:
                                line.kind === 'add'
                                  ? 'var(--mo-diff-add-bg)'
                                  : line.kind === 'del'
                                    ? 'var(--mo-diff-del-bg)'
                                    : 'transparent',
                              color:
                                line.kind === 'add'
                                  ? 'var(--mo-diff-add-fg)'
                                  : line.kind === 'del'
                                    ? 'var(--mo-diff-del-fg)'
                                    : 'var(--mo-fg-muted)',
                            }}
                          >
                            <span className="w-4 shrink-0 select-none opacity-60">
                              {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
                            </span>
                            <span>{line.text}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
