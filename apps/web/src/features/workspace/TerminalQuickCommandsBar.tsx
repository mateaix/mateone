import { useCallback, useEffect, useMemo, useState } from 'react';
import { CornerDownLeft, Plus, Star, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  fetchWorkspaceQuickCommands,
  type QuickCommandItem,
} from '../../lib/engineeringApi';
import {
  addCustomQuickCommand,
  mergeAndOrderQuickCommands,
  readQuickCommandsState,
  removeCustomQuickCommand,
  togglePinQuickCommand,
  writeQuickCommandsState,
  type WorkspaceQuickCommandsState,
} from './quickCommandsStore';

const BASE_SHELL_PRESETS = ['git status -s', 'pwd', 'ls -la'] as const;

const CATEGORY_DOT: Record<string, string> = {
  dev: '#22c55e',
  test: '#3b82f6',
  lint: '#a855f7',
  build: '#f59e0b',
  other: '#64748b',
};

export function TerminalQuickCommandsBar({
  workspaceRoot,
  onRunCommand,
  onPopulateCommand,
}: {
  workspaceRoot: string;
  onRunCommand: (cmd: string) => void;
  onPopulateCommand: (cmd: string) => void;
}) {
  const { t } = useI18n();
  const [discovered, setDiscovered] = useState<QuickCommandItem[]>([]);
  const [state, setState] = useState<WorkspaceQuickCommandsState>(() =>
    readQuickCommandsState(workspaceRoot),
  );
  const [adding, setAdding] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftCmd, setDraftCmd] = useState('');
  const [draftAutoRun, setDraftAutoRun] = useState(true);

  useEffect(() => {
    setState(readQuickCommandsState(workspaceRoot));
    let cancelled = false;
    fetchWorkspaceQuickCommands(workspaceRoot)
      .then((res) => {
        if (!cancelled) {
          setDiscovered(Array.isArray(res.commands) ? res.commands : []);
        }
      })
      .catch(() => {
        if (!cancelled) setDiscovered([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot]);

  const updateState = useCallback(
    (updater: (prev: WorkspaceQuickCommandsState) => WorkspaceQuickCommandsState) => {
      setState((prev) => {
        const next = updater(prev);
        writeQuickCommandsState(workspaceRoot, next);
        return next;
      });
    },
    [workspaceRoot],
  );

  const merged = useMemo(
    () => mergeAndOrderQuickCommands(discovered, state),
    [discovered, state],
  );

  const handleSaveCustom = () => {
    if (!draftCmd.trim()) return;
    updateState((prev) =>
      addCustomQuickCommand(prev, {
        label: draftLabel,
        command: draftCmd,
        appendEnter: draftAutoRun,
      }),
    );
    setDraftLabel('');
    setDraftCmd('');
    setDraftAutoRun(true);
    setAdding(false);
  };

  return (
    <div data-testid="terminal-quick-commands-bar" className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1">
        {BASE_SHELL_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => onRunCommand(preset)}
            className="mo-hover cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {preset}
          </button>
        ))}

        {merged.slice(0, 10).map((item) => (
          <div
            key={item.id}
            data-testid={`quick-cmd-pill-${item.id}`}
            className="inline-flex items-center rounded border text-[10px]"
            style={{
              borderColor: item.pinned
                ? 'var(--mo-composer-border-focus)'
                : 'var(--mo-border-default)',
              backgroundColor: item.pinned ? 'var(--mo-bg-elevated)' : 'transparent',
            }}
            title={`${item.command} (${item.source})`}
          >
            <button
              type="button"
              onClick={() => {
                if (item.appendEnter) {
                  onRunCommand(item.command);
                } else {
                  onPopulateCommand(item.command);
                }
              }}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 px-1.5 py-0.5 font-mono"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: CATEGORY_DOT[item.category] ?? CATEGORY_DOT.other }}
              />
              <span className="max-w-28 truncate">{item.label}</span>
            </button>
            {item.isCustom ? (
              <button
                type="button"
                onClick={() => updateState((prev) => removeCustomQuickCommand(prev, item.id))}
                title={t('workspace.quickCmd.remove')}
                className="cursor-pointer pr-1 opacity-60 hover:text-red-400 hover:opacity-100"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => updateState((prev) => togglePinQuickCommand(prev, item.id))}
                title={item.pinned ? t('workspace.quickCmd.unpin') : t('workspace.quickCmd.pin')}
                className="cursor-pointer pr-1 opacity-60 hover:opacity-100"
                style={{ color: item.pinned ? '#eab308' : 'var(--mo-fg-muted)' }}
              >
                <Star className={`h-2.5 w-2.5 ${item.pinned ? 'fill-current' : ''}`} />
              </button>
            )}
          </div>
        ))}

        <button
          type="button"
          data-testid="quick-cmd-autorun-toggle"
          onClick={() =>
            updateState((prev) => ({
              ...prev,
              autoRunDiscovered: !prev.autoRunDiscovered,
            }))
          }
          title={t('workspace.quickCmd.autoRunHint')}
          className="inline-flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
          style={{
            borderColor: state.autoRunDiscovered
              ? 'var(--mo-composer-border-focus)'
              : 'var(--mo-border-default)',
            color: state.autoRunDiscovered ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
          }}
        >
          <CornerDownLeft className="h-2.5 w-2.5" />
          <span>{t('workspace.quickCmd.autoRun')}</span>
        </button>

        <button
          type="button"
          data-testid="quick-cmd-add-btn"
          onClick={() => setAdding((v) => !v)}
          className="mo-hover inline-flex cursor-pointer items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <Plus className="h-2.5 w-2.5" />
          <span>{t('workspace.quickCmd.add')}</span>
        </button>
      </div>

      {adding && (
        <div
          className="flex flex-col gap-1.5 rounded-lg border p-2 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex gap-1.5">
            <input
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              placeholder={t('workspace.quickCmd.labelPlaceholder')}
              className="w-28 rounded border px-2 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            />
            <input
              value={draftCmd}
              onChange={(e) => setDraftCmd(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSaveCustom()}
              placeholder={t('workspace.quickCmd.commandPlaceholder')}
              className="min-w-0 flex-1 rounded border px-2 py-1 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              <input
                type="checkbox"
                checked={draftAutoRun}
                onChange={(e) => setDraftAutoRun(e.target.checked)}
              />
              <span>{t('workspace.quickCmd.autoRun')}</span>
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="cursor-pointer rounded border px-2 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                data-testid="quick-cmd-save-btn"
                onClick={handleSaveCustom}
                className="cursor-pointer rounded px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
