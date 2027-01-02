import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Box,
  CheckCircle2,
  Columns2,
  FileText,
  FolderTree,
  History,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import {
  UiModal,
  UiSelect,
  UiTextarea,
  UiWorkbenchShell,
  type UiWorkbenchTabItem,
  type WorkbenchChromeProps,
} from '../../components/ui';
import { getImeGuardState, isImeKeyEvent } from '../workspace/imeGuard';
import { resolveSshTabCloseOnModW } from './sshTabShortcuts';
import { useI18n } from '../../i18n';
import { buildSshHostDiagnosePrompt } from './sshChatPrompts';
import { AdversarialReviewPanel } from './AdversarialReviewPanel';
import { SshAuditReplayPanel } from './SshAuditReplayPanel';
import { SshBatchOpsPanel } from './SshBatchOpsPanel';
import { SshHostModal } from './SshHostModal';
import { SshHostMonitorPanel } from './SshHostMonitorPanel';
import { SshHostSidebar } from './SshHostSidebar';
import { SshKeyManagerModal } from './SshKeyManagerModal';
import { SshRemoteHostsPanel } from './SshRemoteHostsPanel';
import { SshSftpWorkspace } from './SshSftpWorkspace';
import { SshTerminalPane } from './SshTerminalPane';
import { OpsContainersPanel } from '../workbench/OpsContainersPanel';
import { OpsLogsCenterPanel } from '../workbench/OpsLogsCenterPanel';
import { sshTransport } from './sshTransport';
import {
  detectClientShortcuts,
  type ReviewDecision,
  type ReviewProposal,
  type SshHostAsset,
  type UpsertHostRequest,
} from './sshTypes';

type SshTab =
  | 'hosts'
  | 'terminal'
  | 'files'
  | 'monitor'
  | 'containers'
  | 'logs'
  | 'review'
  | 'audit'
  | 'batch';

interface TerminalTabItem {
  id: string;
  hostId: string;
  baseLabel: string;
  label: string;
  loopback: boolean;
}

function readSshRouteParams(): { tab: SshTab | null; reviewId: string | null } {
  if (typeof window === 'undefined') return { tab: null, reviewId: null };
  const qs = new URLSearchParams(window.location.search);
  const rawTab = qs.get('tab');
  const reviewId = qs.get('reviewId')?.trim() || null;
  const validTab: SshTab | null =
    rawTab === 'hosts' ||
    rawTab === 'terminal' ||
    rawTab === 'files' ||
    rawTab === 'monitor' ||
    rawTab === 'containers' ||
    rawTab === 'logs' ||
    rawTab === 'review' ||
    rawTab === 'audit' ||
    rawTab === 'batch'
      ? rawTab
      : null;
  return { tab: reviewId ? 'review' : validTab, reviewId };
}

export function SshOpsWorkbenchView({
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onAttachToChat,
}: WorkbenchChromeProps & {
  onAttachToChat?: (prompt: string) => void;
} = {}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SshTab>(() => readSshRouteParams().tab ?? 'hosts');
  const [highlightedReviewId, setHighlightedReviewId] = useState<string | null>(
    () => readSshRouteParams().reviewId,
  );
  const [hosts, setHosts] = useState<SshHostAsset[]>([]);
  const [reviews, setReviews] = useState<ReviewProposal[]>([]);
  const [termTabs, setTermTabs] = useState<TerminalTabItem[]>([]);
  const [activeTermTabId, setActiveTermTabId] = useState<string | null>(null);
  const [secondaryTermTabId, setSecondaryTermTabId] = useState<string | null>(null);
  const [splitMode, setSplitMode] = useState(false);
  const [sftpOpen, setSftpOpen] = useState(false);
  const [sftpExpanded, setSftpExpanded] = useState(false);
  const [terminalInFullSftp, setTerminalInFullSftp] = useState(false);
  const [filesTerminalOpen, setFilesTerminalOpen] = useState(false);
  const [terminalDockHeight, setTerminalDockHeight] = useState(38);
  const [hostsSidebarOpen, setHostsSidebarOpen] = useState(false);
  const dockContainerRef = useRef<HTMLDivElement>(null);
  const focusedTermPaneRef = useRef<'primary' | 'secondary'>('primary');

  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [editingHost, setEditingHost] = useState<SshHostAsset | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [keyManagerOpen, setKeyManagerOpen] = useState(false);
  const [configWarnings, setConfigWarnings] = useState<string[]>([]);
  const [syncingConfig, setSyncingConfig] = useState(false);
  const [sftpHostId, setSftpHostId] = useState<string>('');
  const [selectedHostId, setSelectedHostId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeIsError, setNoticeIsError] = useState(false);
  const showNotice = useCallback((msg: string | null, isError = false) => {
    setNotice(msg);
    setNoticeIsError(isError);
  }, []);
  const [quickReviewId, setQuickReviewId] = useState<string | null>(null);
  const [dismissedReviewIds, setDismissedReviewIds] = useState<Set<string>>(() => new Set());
  const [disconnectSignals, setDisconnectSignals] = useState<Record<string, number>>({});
  const [aiOpsBarOpen, setAiOpsBarOpen] = useState(false);

  const shortcuts = useMemo(() => detectClientShortcuts(), []);

  const refreshAll = useCallback(async () => {
    try {
      const [h, r] = await Promise.all([sshTransport.listHosts(), sshTransport.listReviews()]);
      setHosts(Array.isArray(h) ? h : []);
      setReviews(Array.isArray(r) ? r : []);
    } catch {
      // keep existing UI cleanly
    }
  }, []);

  const handleSyncLocalConfig = useCallback(async (silent = false) => {
    setSyncingConfig(true);
    try {
      const res = await sshTransport.syncLocalSshConfig();
      setHosts(Array.isArray(res.hosts) ? res.hosts : []);
      setConfigWarnings(Array.isArray(res.warnings) ? res.warnings : []);
      if (!silent) {
        showNotice(t('ssh.remote.syncedNotice', { count: res.hosts.length }), false);
      }
    } catch (e) {
      if (!silent) {
        showNotice(e instanceof Error ? e.message : String(e), true);
      }
    } finally {
      setSyncingConfig(false);
    }
  }, [showNotice, t]);

  useEffect(() => {
    void refreshAll();
    void handleSyncLocalConfig(true);
    const syncRoute = () => {
      const next = readSshRouteParams();
      if (next.tab) setTab(next.tab);
      setHighlightedReviewId(next.reviewId);
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('mateone:ssh-route', syncRoute);
    const unsub = sshTransport.subscribeEvents((eventName, payload) => {
      void refreshAll();
      if (eventName === 'ssh:review-pending' && payload && typeof payload === 'object') {
        const maybeId = (payload as { id?: unknown }).id;
        if (typeof maybeId === 'string' && maybeId.length > 0) {
          setQuickReviewId(maybeId);
        }
      }
    });
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('mateone:ssh-route', syncRoute);
      unsub();
    };
  }, [refreshAll, handleSyncLocalConfig]);

  useEffect(() => {
    if (!quickReviewId) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDismissedReviewIds((prev) => new Set(prev).add(quickReviewId));
        setQuickReviewId(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [quickReviewId]);

  const pendingReviewCount = useMemo(
    () => reviews.filter((r) => r.status === 'pending_review').length,
    [reviews],
  );

  const openTermTab = (
    hostId: string,
    baseLabel: string,
    loopback: boolean,
    switchTab = true,
  ) => {
    const id = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setTermTabs((prev) => {
      const sameCount = prev.filter((item) => item.baseLabel === baseLabel).length;
      const next = [...prev, { id, hostId, baseLabel, label: baseLabel, loopback }];
      if (sameCount === 0) return next;
      let idx = 0;
      return next.map((item) => {
        if (item.baseLabel !== baseLabel) return item;
        idx += 1;
        return { ...item, label: `${baseLabel} #${idx}` };
      });
    });
    setSplitMode(false);
    setSecondaryTermTabId(null);
    setActiveTermTabId(id);
    setSelectedHostId(hostId);
    setSftpHostId(hostId);
    if (switchTab) setTab('terminal');
  };

  const enterHostWorkspace = (
    host: SshHostAsset,
    targetTab: 'terminal' | 'files' | 'monitor' = 'terminal',
  ) => {
    if (targetTab === 'terminal') {
      void handleSelectConnect(host, false);
      return;
    }
    setSelectedHostId(host.id);
    setSftpHostId(host.id);
    setTab(targetTab);
  };

  const exitHostWorkspace = () => {
    setSelectedHostId(null);
    setSftpOpen(false);
    setSftpExpanded(false);
    setTerminalInFullSftp(false);
    setFilesTerminalOpen(false);
    setTab('hosts');
  };

  const handleDeleteHost = (id: string) => {
    void sshTransport.deleteHost(id).then(() => {
      setTermTabs((prev) => {
        const next = prev.filter((item) => item.hostId !== id);
        if (activeTermTabId && !next.some((item) => item.id === activeTermTabId)) {
          setActiveTermTabId(next[next.length - 1]?.id ?? null);
        }
        if (secondaryTermTabId && !next.some((item) => item.id === secondaryTermTabId)) {
          setSecondaryTermTabId(null);
        }
        return next;
      });
      if (selectedHostId === id) {
        exitHostWorkspace();
      }
      return refreshAll();
    });
  };

  const toggleSftpExpanded = () => {
    setSftpExpanded((prev) => {
      const next = !prev;
      if (next) {
        setHostsSidebarOpen(false);
        setTerminalInFullSftp(false);
      }
      return next;
    });
  };

  const closeTermTab = (id: string) => {
    setTermTabs((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (activeTermTabId === id) {
        const nextActive = next[next.length - 1] ?? null;
        setActiveTermTabId(nextActive?.id ?? null);
        if (nextActive && !nextActive.loopback) {
          setSelectedHostId(nextActive.hostId);
          setSftpHostId(nextActive.hostId);
        }
      }
      if (secondaryTermTabId === id) {
        setSecondaryTermTabId(null);
      }
      return next;
    });
  };

  const handleSelectConnect = async (host: SshHostAsset, loopback = false, switchTab = true) => {
    if (!loopback) {
      try {
        await sshTransport.connectHost(host.id);
        await refreshAll();
        showNotice(null, false);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        showNotice(`连接 ${host.name} 失败：${msg}`, true);
        await refreshAll();
        return;
      }
    }
    openTermTab(host.id, host.name, loopback, switchTab);
  };

  const handleSaveHost = async (req: UpsertHostRequest) => {
    const saved = await sshTransport.upsertHost(req);
    await refreshAll();
    showNotice(t('ssh.hosts.savedNotice', { name: saved.name }), false);
  };

  const handleImportConfig = async () => {
    if (!importText.trim()) return;
    try {
      const imported = await sshTransport.importSshConfig(importText);
      setImportOpen(false);
      setImportText('');
      await refreshAll();
      showNotice(
        imported.length > 0
          ? t('ssh.hosts.importSuccess', { count: imported.length })
          : t('ssh.hosts.importEmpty'),
        false,
      );
    } catch (e) {
      showNotice(e instanceof Error ? e.message : String(e), true);
    }
  };

  const handleProposeReview = async (
    hostIds: string[],
    title: string,
    command: string,
  ): Promise<ReviewProposal> => {
    const created = await sshTransport.proposeReview(hostIds, title, command);
    await refreshAll();
    if (created.status === 'pending_review') {
      setQuickReviewId(created.id);
      setDismissedReviewIds((prev) => {
        const next = new Set(prev);
        next.delete(created.id);
        return next;
      });
      setNotice(t('ssh.review.noticePending', { id: created.id }));
      setNoticeIsError(false);
    } else if (created.blockedByPolicy) {
      showNotice(t('ssh.review.noticeBlocked', { id: created.id }), true);
    } else {
      showNotice(t('ssh.review.noticeAutoApproved', { id: created.id }), false);
    }
    return created;
  };

  const handleDecideReview = async (reviewId: string, decision: ReviewDecision) => {
    await sshTransport.decideReview(reviewId, decision);
    if (quickReviewId === reviewId) {
      setQuickReviewId(null);
    }
    await refreshAll();
  };

  const activeQuickReview = useMemo(() => {
    const pending = reviews.filter(
      (r) => r.status === 'pending_review' && !dismissedReviewIds.has(r.id),
    );
    if (quickReviewId) {
      const hit = pending.find((r) => r.id === quickReviewId);
      if (hit) return hit;
    }
    return null;
  }, [reviews, quickReviewId, dismissedReviewIds]);

  const activeTab = termTabs.find((item) => item.id === activeTermTabId) ?? null;
  const isFullDualSftp = sftpOpen && sftpExpanded && Boolean(activeTab);
  const isFilesDockedTerminal = tab === 'files' && filesTerminalOpen;
  const isBottomDockedTerminal = (tab === 'terminal' && isFullDualSftp && terminalInFullSftp) || isFilesDockedTerminal;
  const terminalAreaVisible = (tab === 'terminal' && (!isFullDualSftp || terminalInFullSftp)) || isFilesDockedTerminal;
  const showTerminalContainer = tab === 'terminal' || isFilesDockedTerminal;

  // Deep-link fallback: if URL opened a host-scoped tab directly, auto-bind a host
  useEffect(() => {
    if (selectedHostId !== null || hosts.length === 0) return;
    if (tab === 'terminal' || tab === 'files' || tab === 'monitor') {
      const fallback = hosts.find((h) => h.status === 'connected') ?? hosts[0];
      if (fallback) {
        setSelectedHostId(fallback.id);
        setSftpHostId(fallback.id);
      }
    }
  }, [tab, hosts, selectedHostId]);

  const toggleFilesTerminal = useCallback(() => {
    const target =
      (selectedHostId ? hosts.find((h) => h.id === selectedHostId) : null) ??
      hosts.find((h) => h.id === sftpHostId) ??
      hosts.find((h) => h.status === 'connected') ??
      hosts[0] ??
      null;
    setFilesTerminalOpen((prev) => {
      const next = !prev;
      if (next && target) {
        const existing = termTabs.find((item) => item.hostId === target.id);
        if (existing) {
          setActiveTermTabId(existing.id);
        } else {
          void handleSelectConnect(target, false, false);
        }
      }
      return next;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHostId, sftpHostId, hosts, termTabs]);

  // Ctrl+` toggles bottom-docked terminal; Cmd/Ctrl+W closes focused SSH terminal tab
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.key === '`') {
        if (tab === 'terminal' && isFullDualSftp) {
          e.preventDefault();
          setTerminalInFullSftp((v) => !v);
        } else if (tab === 'files' && selectedHostId !== null) {
          e.preventDefault();
          toggleFilesTerminal();
        }
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'w' &&
        (tab === 'terminal' || isFilesDockedTerminal) &&
        termTabs.length > 0 &&
        !isImeKeyEvent(e, getImeGuardState()) &&
        !document.querySelector('[role="dialog"]')
      ) {
        const targetId = resolveSshTabCloseOnModW({
          activeTermTabId,
          secondaryTermTabId,
          focusedPane: focusedTermPaneRef.current,
        });
        if (targetId) {
          e.preventDefault();
          closeTermTab(targetId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, isFullDualSftp, isFilesDockedTerminal, selectedHostId, termTabs.length, activeTermTabId, secondaryTermTabId, toggleFilesTerminal]);

  const handleStartDockResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      const container = dockContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const pct = ((rect.bottom - ev.clientY) / rect.height) * 100;
      setTerminalDockHeight(Math.max(20, Math.min(70, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const connectedHosts = useMemo(
    () => hosts.filter((h) => h.status === 'connected'),
    [hosts],
  );
  const selectedHost = useMemo(
    () => (selectedHostId ? hosts.find((h) => h.id === selectedHostId) ?? null : null),
    [hosts, selectedHostId],
  );
  const inHostContext = selectedHostId !== null;
  const focusedHost =
    selectedHost ?? hosts.find((h) => h.id === activeTab?.hostId) ?? null;
  useEffect(() => {
    if (termTabs.length < 2 && splitMode) {
      setSplitMode(false);
      setSecondaryTermTabId(null);
    }
  }, [termTabs.length, splitMode]);

  const secondaryTab =
    splitMode && !isBottomDockedTerminal
      ? termTabs.find((item) => item.id === secondaryTermTabId && item.id !== activeTermTabId) ??
        termTabs.find((item) => item.id !== activeTermTabId) ??
        null
      : null;
  const secondaryOptions = termTabs
    .filter((item) => item.id !== activeTab?.id)
    .map((item) => ({ value: item.id, label: item.label }));

  const navTabs: UiWorkbenchTabItem<SshTab>[] = inHostContext
    ? [
        { id: 'terminal', label: '终端', icon: <Terminal className="h-3.5 w-3.5" />, testId: 'ssh-tab-terminal' },
        { id: 'files', label: t('ssh.tabFiles'), icon: <FolderTree className="h-3.5 w-3.5" />, testId: 'ssh-tab-files' },
        { id: 'monitor', label: t('ssh.tabMonitor'), icon: <Activity className="h-3.5 w-3.5" />, testId: 'ssh-tab-monitor' },
        {
          id: 'review',
          label: t('ssh.tabReview'),
          icon: <ShieldAlert className="h-3.5 w-3.5" />,
          count: pendingReviewCount,
          countTone: 'amber',
          testId: 'ssh-tab-review',
        },
        { id: 'audit', label: t('ssh.tabAudit'), icon: <History className="h-3.5 w-3.5" />, testId: 'ssh-tab-audit' },
      ]
    : [
        { id: 'hosts', label: t('ssh.tabHosts'), icon: <Server className="h-3.5 w-3.5" />, count: hosts.length, testId: 'ssh-tab-hosts' },
        { id: 'containers', label: '容器与 K8s', icon: <Box className="h-3.5 w-3.5" />, testId: 'ssh-tab-containers' },
        { id: 'logs', label: '统一日志', icon: <FileText className="h-3.5 w-3.5" />, testId: 'ssh-tab-logs' },
        { id: 'batch', label: t('ssh.tabBatch'), icon: <Layers className="h-3.5 w-3.5" />, testId: 'ssh-tab-batch' },
        {
          id: 'review',
          label: t('ssh.tabReview'),
          icon: <ShieldAlert className="h-3.5 w-3.5" />,
          count: pendingReviewCount,
          countTone: 'amber',
          testId: 'ssh-tab-review',
        },
        { id: 'audit', label: t('ssh.tabAudit'), icon: <History className="h-3.5 w-3.5" />, testId: 'ssh-tab-audit' },
      ];

  return (
    <>
      <UiWorkbenchShell<SshTab>
        testId="ssh-ops-workbench-view"
        headerTestId="ssh-workbench-header"
        chrome={{ onOpenMobileMenu, desktopSidebarCollapsed, onToggleDesktopSidebar }}
        icon={<Terminal className="h-3.5 w-3.5" />}
        title={t('ssh.pageTitle')}
        headerLeft={
          inHostContext ? (
            <>
              <button
                type="button"
                data-testid="ssh-back-to-hosts"
                onClick={exitHostWorkspace}
                className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>返回主机</span>
              </button>
              <span className="text-xs opacity-35" style={{ color: 'var(--mo-fg-muted)' }}>/</span>
              {selectedHost && (
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    selectedHost.status === 'connected'
                      ? 'bg-emerald-500'
                      : selectedHost.status === 'connecting' || selectedHost.status === 'reconnecting'
                        ? 'animate-pulse bg-amber-400'
                        : selectedHost.status === 'error'
                          ? 'bg-red-500'
                          : 'bg-zinc-400/70'
                  }`}
                />
              )}
              <select
                aria-label="切换目标主机"
                value={selectedHost?.id ?? selectedHostId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (!nextId) return;
                  const existingTerm = termTabs.find((item) => item.hostId === nextId);
                  if (existingTerm) {
                    setSelectedHostId(nextId);
                    setSftpHostId(nextId);
                    setActiveTermTabId(existingTerm.id);
                  } else if (tab === 'terminal' || filesTerminalOpen || terminalInFullSftp) {
                    const nextHost = hosts.find((h) => h.id === nextId);
                    if (nextHost) {
                      void handleSelectConnect(nextHost, false, tab === 'terminal');
                    }
                  } else {
                    setSelectedHostId(nextId);
                    setSftpHostId(nextId);
                  }
                }}
                className="h-7 max-w-[220px] cursor-pointer rounded-md border px-2 text-xs font-medium outline-none"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {hosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.username}@{h.hostname})
                  </option>
                ))}
              </select>
              {selectedHost && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedHost.status === 'connected') {
                      setDisconnectSignals((prev) => ({
                        ...prev,
                        [selectedHost.id]: (prev[selectedHost.id] ?? 0) + 1,
                      }));
                      void sshTransport.disconnectHost(selectedHost.id).then(() => refreshAll());
                    } else {
                      void handleSelectConnect(selectedHost, false);
                    }
                  }}
                  className="mo-hover hidden h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium md:inline-flex"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: selectedHost.status === 'connected' ? 'var(--mo-fg-secondary)' : 'var(--mo-accent-primary)',
                  }}
                >
                  <span>{selectedHost.status === 'connected' ? t('ssh.hosts.disconnect') : t('ssh.hosts.connect')}</span>
                </button>
              )}
            </>
          ) : connectedHosts.length > 0 ? (
            <div className="hidden items-center gap-1.5 md:flex">
              {connectedHosts.slice(0, 3).map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => enterHostWorkspace(ch, 'terminal')}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-primary)',
                  }}
                  title={`回到已连接主机 ${ch.name}`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span className="max-w-[120px] truncate">{ch.name}</span>
                </button>
              ))}
            </div>
          ) : undefined
        }
        headerRight={
          <>
            <span
              className="hidden shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-medium xl:inline-flex"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
              title={t('ssh.pageSubtitle', {
                copy: shortcuts.copy,
                paste: shortcuts.paste,
                search: shortcuts.search,
              })}
            >
              {sshTransport.isDesktopTauri() ? t('ssh.transportTauri') : t('ssh.transportRuntime')}
            </span>
            {onAttachToChat && (
              <button
                type="button"
                data-testid="ssh-header-ai-diagnose"
                onClick={() => onAttachToChat(buildSshHostDiagnosePrompt(focusedHost))}
                className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-accent-primary)',
                }}
                title="一键发起当前主机只读健康诊断"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">AI 诊断</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              title="刷新主机与审查状态"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingConfig ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
        tabs={navTabs}
        activeTab={tab}
        onTabChange={setTab}
        notice={
          notice
            ? {
                text: notice,
                tone: noticeIsError ? 'error' : 'warning',
                testId: 'ssh-workbench-notice',
                onDismiss: () => showNotice(null, false),
              }
            : null
        }
        aiBar={
          onAttachToChat
            ? {
                open: aiOpsBarOpen,
                onOpenChange: setAiOpsBarOpen,
                toggleLabel: 'AI 问运维',
                toggleTestId: 'ssh-header-ai-ask',
                barTestId: 'ssh-nl-ask-bar',
                contextBadge: focusedHost ? focusedHost.name : '全部主机',
                placeholder: '向当前主机提问或发起只读运维巡检（Enter 发送至会话）...',
                allowEmptySubmit: true,
                presets: [
                  { label: '排查高 CPU/内存' },
                  { label: '检查磁盘与大文件' },
                  { label: '查看最近错误日志' },
                ],
                onSubmit: (q) => onAttachToChat(buildSshHostDiagnosePrompt(focusedHost, q || undefined)),
              }
            : undefined
        }
        bodyMode="bleed"
      >
        <div
          ref={dockContainerRef}
          className={`flex min-h-0 flex-1 overflow-hidden ${isFilesDockedTerminal ? 'flex-col' : ''}`}
        >
        {tab === 'hosts' && (
          <div className="min-h-0 flex-1">
            <SshRemoteHostsPanel
              hosts={hosts}
              configWarnings={configWarnings}
              syncing={syncingConfig}
              onSyncLocal={() => handleSyncLocalConfig(false)}
              onOpenKeys={() => setKeyManagerOpen(true)}
              onAddHost={() => {
                setEditingHost(null);
                setHostModalOpen(true);
              }}
              onEditHost={(h) => {
                setEditingHost(h);
                setHostModalOpen(true);
              }}
              onDeleteHost={handleDeleteHost}
              onConnect={async (h) => {
                await handleSelectConnect(h, false);
              }}
              onEnterHost={(h) => enterHostWorkspace(h, 'terminal')}
              onDisconnect={async (id) => {
                setDisconnectSignals((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
                await sshTransport.disconnectHost(id);
                await refreshAll();
              }}
              onToggleAutoConnect={async (h, next) => {
                await sshTransport.upsertHost({
                  id: h.id,
                  name: h.name,
                  group: h.group,
                  hostname: h.hostname,
                  port: h.port,
                  username: h.username,
                  authMethod: h.authMethod,
                  identityFile: h.identityFile ?? undefined,
                  jumpHostId: h.jumpHostId ?? '',
                  portForwards: h.portForwards,
                  strictHostKey: h.strictHostKey,
                  autoConnect: next,
                  source: h.source,
                  notes: h.notes,
                });
                await refreshAll();
              }}
              onOpenTerminal={(h) => enterHostWorkspace(h, 'terminal')}
              onOpenSftp={(h) => enterHostWorkspace(h, 'files')}
              onOpenMonitor={(h) => enterHostWorkspace(h, 'monitor')}
              onAskAiHost={
                onAttachToChat
                  ? (h) => onAttachToChat(buildSshHostDiagnosePrompt(h))
                  : undefined
              }
            />
          </div>
        )}
        <div
          className={
            isFilesDockedTerminal
              ? 'order-2 flex min-h-0 w-full shrink-0 flex-col px-3 pb-3'
              : showTerminalContainer
                ? 'flex min-h-0 w-full flex-1 flex-col md:flex-row'
                : 'hidden'
          }
          style={
            isFilesDockedTerminal
              ? { height: `${terminalDockHeight}%`, minHeight: 180 }
              : undefined
          }
        >
          {hostsSidebarOpen && !isFilesDockedTerminal && (
            <SshHostSidebar
              hosts={hosts}
              activeHostId={activeTab?.hostId ?? null}
              onSelectConnect={(h, lb) => void handleSelectConnect(h, lb)}
              onDisconnect={(id) => {
                setDisconnectSignals((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
                void sshTransport.disconnectHost(id).then(() => refreshAll());
              }}
              onAddHost={() => {
                setEditingHost(null);
                setHostModalOpen(true);
              }}
              onEditHost={(h) => {
                setEditingHost(h);
                setHostModalOpen(true);
              }}
              onDeleteHost={handleDeleteHost}
              onOpenImport={() => setImportOpen(true)}
              onOpenLocalPreview={() => openTermTab('local-preview', t('ssh.tabs.newLocal'), true)}
            />
          )}

          <div
            className={
              isFilesDockedTerminal
                ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-1'
                : 'flex min-h-[280px] min-w-0 flex-1 flex-col gap-2 p-2.5'
            }
          >
            {isFilesDockedTerminal && (
              <div
                data-testid="ssh-terminal-resize-handle"
                onMouseDown={handleStartDockResize}
                title="拖拽调整终端高度"
                className="flex h-1.5 w-full shrink-0 cursor-row-resize items-center justify-center rounded-full hover:bg-[var(--mo-accent-primary)]/20"
              >
                <span
                  className="h-0.5 w-12 rounded-full opacity-45"
                  style={{ backgroundColor: 'var(--mo-fg-muted)' }}
                />
              </div>
            )}
            {/* Non-intrusive Pending Review Alert Banner (never rips user out of active terminal) */}
            {activeQuickReview && (
              <div
                data-testid="ssh-quick-review-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <span className="shrink-0 rounded-full border border-amber-500/40 px-1.5 py-px font-mono text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-300">
                    {activeQuickReview.riskLevel}
                  </span>
                  <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t('ssh.review.quickBanner')}: {activeQuickReview.title}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                  <button
                    type="button"
                    disabled={activeQuickReview.blockedByPolicy}
                    onClick={() =>
                      void handleDecideReview(activeQuickReview.id, { action: 'approve', note: '' })
                    }
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-emerald-600 px-2.5 text-[10.5px] font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    <span>{t('ssh.review.approve')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleDecideReview(activeQuickReview.id, { action: 'reject', note: '' })
                    }
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 text-[10.5px] font-medium text-red-500 hover:bg-red-500/20"
                  >
                    <XCircle className="h-3 w-3" />
                    <span>{t('ssh.review.reject')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickReviewId(null);
                      setTab('review');
                    }}
                    className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full border px-2.5 text-[10.5px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    {t('ssh.review.openFull')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDismissedReviewIds((prev) => new Set(prev).add(activeQuickReview.id));
                      setQuickReviewId(null);
                    }}
                    className="cursor-pointer p-0.5 opacity-60 hover:opacity-100"
                    aria-label={t('ssh.tabs.close')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Multi-tab bar + split toggle (hidden during full-width dual-pane SFTP or Files dock to reclaim vertical space) */}
            {!isFullDualSftp && !isFilesDockedTerminal && (
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                <button
                  type="button"
                  data-testid="ssh-toggle-hosts-btn"
                  onClick={() => setHostsSidebarOpen((v) => !v)}
                  className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  title={t('ssh.hosts.title')}
                  aria-label={t('ssh.hosts.title')}
                >
                  {hostsSidebarOpen ? (
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  ) : (
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  )}
                </button>
                {termTabs.map((item) => {
                  const active = item.id === activeTermTabId;
                  return (
                    <div
                      key={item.id}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]"
                      style={{
                        borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        backgroundColor: active ? 'var(--mo-bg-surface)' : 'transparent',
                        color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTermTabId(item.id);
                          if (!item.loopback) {
                            setSelectedHostId(item.hostId);
                            setSftpHostId(item.hostId);
                          }
                        }}
                        className="cursor-pointer font-medium"
                      >
                        {item.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => closeTermTab(item.id)}
                        className="cursor-pointer opacity-60 hover:opacity-100"
                        aria-label={t('ssh.tabs.close')}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => openTermTab('local-preview', t('ssh.tabs.newLocal'), true)}
                  className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              {termTabs.length >= 2 && (
                <button
                  type="button"
                  data-testid="ssh-split-mode-toggle"
                  onClick={() => setSplitMode((v) => !v)}
                  className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  {splitMode ? <Square className="h-3 w-3" /> : <Columns2 className="h-3 w-3" />}
                  <span>{splitMode ? t('ssh.tabs.splitOff') : t('ssh.tabs.splitOn')}</span>
                </button>
              )}
            </div>
            )}

            {termTabs.length > 0 ? (
              <div className="relative flex min-h-0 flex-1 flex-col gap-2">
                {splitMode && secondaryTab && (
                  <div
                    data-testid="ssh-split-toolbar"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11px]"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-surface)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    <span className="truncate">
                      {t('ssh.tabs.paneLeft')}: <strong style={{ color: 'var(--mo-fg-primary)' }}>{activeTab?.label}</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0">{t('ssh.tabs.paneRight')}:</span>
                      <div className="w-[180px]">
                        <UiSelect
                          variant="field"
                          ariaLabel={t('ssh.tabs.paneRight')}
                          value={secondaryTab.id}
                          onChange={(val) => setSecondaryTermTabId(val)}
                          options={secondaryOptions}
                        />
                      </div>
                    </div>
                  </div>
                )}
                <div
                  className={
                    isFullDualSftp && !isFilesDockedTerminal
                      ? 'flex min-h-0 flex-1 flex-col gap-1'
                      : isFilesDockedTerminal
                        ? 'flex min-h-0 flex-1 flex-col'
                        : 'relative flex min-h-0 flex-1 gap-2'
                  }
                >
                  {isBottomDockedTerminal && !isFilesDockedTerminal && (
                    <div
                      data-testid="ssh-terminal-resize-handle"
                      onMouseDown={handleStartDockResize}
                      title="拖拽调整终端高度"
                      className="order-2 flex h-1.5 w-full shrink-0 cursor-row-resize items-center justify-center rounded-full hover:bg-[var(--mo-accent-primary)]/20"
                    >
                      <span
                        className="h-0.5 w-12 rounded-full opacity-45"
                        style={{ backgroundColor: 'var(--mo-fg-muted)' }}
                      />
                    </div>
                  )}
                  <div
                    className={
                      !terminalAreaVisible
                        ? 'hidden'
                        : isFilesDockedTerminal
                          ? 'order-2 flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-xl border'
                          : isFullDualSftp
                            ? 'order-2 flex min-h-[180px] shrink-0 flex-col overflow-hidden rounded-xl border'
                            : `grid min-h-0 flex-1 gap-2 ${secondaryTab ? 'md:grid-cols-2' : ''}`
                    }
                    style={
                      isBottomDockedTerminal && terminalAreaVisible
                        ? {
                            height: isFilesDockedTerminal ? undefined : `${terminalDockHeight}%`,
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-surface)',
                          }
                        : undefined
                    }
                  >
                    {isBottomDockedTerminal && terminalAreaVisible && activeTab && (
                      <div
                        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1 text-[11px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        <div className="flex items-center gap-1.5">
                          <Terminal className="h-3 w-3" />
                          <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                            当前终端 · {activeTab.label}
                          </span>
                          <span className="hidden text-[10px] opacity-55 sm:inline">Ctrl+` 显隐</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {!isFilesDockedTerminal && (
                            <button
                              type="button"
                              onClick={toggleSftpExpanded}
                              className="mo-hover inline-flex h-5 cursor-pointer items-center rounded px-1.5 text-[10.5px]"
                              style={{ color: 'var(--mo-fg-secondary)' }}
                            >
                              恢复左右分屏
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid="ssh-hide-docked-terminal"
                            onClick={() => {
                              if (isFilesDockedTerminal) setFilesTerminalOpen(false);
                              else setTerminalInFullSftp(false);
                            }}
                            className="mo-hover inline-flex h-5 cursor-pointer items-center gap-0.5 rounded px-1.5 text-[10.5px]"
                            style={{ color: 'var(--mo-fg-secondary)' }}
                          >
                            <X className="h-3 w-3" />
                            <span>隐藏</span>
                          </button>
                        </div>
                      </div>
                    )}
                    <div
                      className={
                        isBottomDockedTerminal && terminalAreaVisible
                          ? `grid min-h-0 flex-1 gap-2 p-1.5 ${secondaryTab ? 'md:grid-cols-2' : ''}`
                          : 'contents'
                      }
                    >
                    {termTabs.map((item) => {
                      const isPrimary = item.id === activeTab?.id;
                      const isSecondary = item.id === secondaryTab?.id;
                      const isShown = isPrimary || isSecondary;
                      return (
                        <div
                          key={item.id}
                          onFocusCapture={() => {
                            focusedTermPaneRef.current = isSecondary && !isPrimary ? 'secondary' : 'primary';
                          }}
                          onMouseDownCapture={() => {
                            focusedTermPaneRef.current = isSecondary && !isPrimary ? 'secondary' : 'primary';
                          }}
                          onClick={() => {
                            if (isSecondary && !isPrimary) {
                              setSecondaryTermTabId(activeTab?.id ?? null);
                              setActiveTermTabId(item.id);
                              if (!item.loopback) {
                                setSelectedHostId(item.hostId);
                                setSftpHostId(item.hostId);
                              }
                            }
                          }}
                          className={
                            isShown
                              ? `flex min-h-0 min-w-0 flex-1 rounded-xl ${
                                  secondaryTab
                                    ? isPrimary
                                      ? 'order-1 ring-1 ring-[var(--mo-accent-primary)]/60'
                                      : 'order-2'
                                    : ''
                                }`
                              : 'hidden'
                          }
                        >
                          <SshTerminalPane
                            hostId={item.hostId}
                            hostLabel={item.label}
                            loopback={item.loopback}
                            visible={terminalAreaVisible && isShown}
                            disconnectSignal={disconnectSignals[item.hostId] ?? 0}
                            onToggleSftp={
                              isPrimary && !isFilesDockedTerminal
                                ? () => setSftpOpen((v) => !v)
                                : undefined
                            }
                            onProposeReview={(cmd) =>
                              void handleProposeReview([item.hostId], cmd.slice(0, 48), cmd)
                            }
                            onAttachToChat={onAttachToChat}
                          />
                        </div>
                      );
                    })}
                    </div>
                  </div>
                  {sftpOpen && activeTab && !isFilesDockedTerminal && (
                    <div
                      className={
                        isFullDualSftp
                          ? 'order-1 flex min-h-0 w-full flex-1 flex-col overflow-hidden'
                          : 'absolute inset-y-0 right-0 z-20 flex w-[380px] max-w-full shrink-0 flex-col overflow-hidden rounded-xl border shadow-xl xl:static xl:z-auto xl:w-[40%] xl:max-w-[520px] xl:border-0 xl:shadow-none'
                      }
                      style={
                        isFullDualSftp
                          ? undefined
                          : {
                              backgroundColor: 'var(--mo-composer-bg)',
                              borderColor: 'var(--mo-border-default)',
                            }
                      }
                    >
                      <div className="min-h-0 flex-1">
                        <SshSftpWorkspace
                          hostId={activeTab.hostId}
                          hostLabel={activeTab.label}
                          loopback={activeTab.loopback}
                          expanded={sftpExpanded}
                          onToggleExpand={toggleSftpExpanded}
                          terminalVisible={terminalInFullSftp}
                          onToggleTerminal={
                            isFullDualSftp
                              ? () => setTerminalInFullSftp((v) => !v)
                              : undefined
                          }
                          onClose={() => {
                            setSftpOpen(false);
                            setSftpExpanded(false);
                            setTerminalInFullSftp(false);
                          }}
                          onProposeReview={async (title, script) => {
                            const created = await handleProposeReview([activeTab.hostId], title, script);
                            if (typeof window !== 'undefined' && window.innerWidth < 1280) {
                              setSftpOpen(false);
                            }
                            return created;
                          }}
                          onAttachToChat={onAttachToChat}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                <Terminal className="h-7 w-7 opacity-50" />
                <span>{t('ssh.tabs.empty')}</span>
              </div>
            )}
          </div>
        </div>
        {tab === 'files' && (() => {
          const targetHost =
            selectedHost ??
            hosts.find((h) => h.id === sftpHostId) ??
            hosts.find((h) => h.status === 'connected') ??
            hosts[0] ??
            null;
          return (
            <div className={`order-1 flex min-h-0 flex-1 flex-col gap-2.5 p-3 ${isFilesDockedTerminal ? 'pb-1.5' : ''}`}>
              {!inHostContext && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('ssh.sftp.targetHost')}:
                </span>
                <div className="w-[240px]">
                  <UiSelect
                    variant="field"
                    ariaLabel={t('ssh.sftp.targetHost')}
                    value={targetHost?.id ?? ''}
                    onChange={(val) => setSftpHostId(val)}
                    options={
                      hosts.length > 0
                        ? hosts.map((h) => ({ value: h.id, label: `${h.name} (${h.status})` }))
                        : [{ value: '', label: t('ssh.hosts.empty') }]
                    }
                  />
                </div>
              </div>
              )}
              <div className="min-h-0 flex-1">
                <SshSftpWorkspace
                  hostId={targetHost?.id ?? 'local-preview'}
                  hostLabel={targetHost?.name ?? 'local-preview'}
                  mode="full"
                  defaultDualPane
                  terminalVisible={filesTerminalOpen}
                  onToggleTerminal={toggleFilesTerminal}
                  hostConnected={targetHost ? targetHost.status === 'connected' : false}
                  onConnectHost={
                    targetHost
                      ? async () => {
                          await sshTransport.connectHost(targetHost.id);
                          await refreshAll();
                        }
                      : undefined
                  }
                  onProposeReview={(title, script) =>
                    handleProposeReview(targetHost ? [targetHost.id] : ['local-preview'], title, script)
                  }
                  onAttachToChat={onAttachToChat}
                />
              </div>
            </div>
          );
        })()}
        {tab === 'monitor' && (
          <div className="min-h-0 flex-1">
            <SshHostMonitorPanel
              key={selectedHost?.id ?? 'none'}
              hosts={hosts}
              initialHostId={selectedHost?.id ?? activeTab?.hostId ?? null}
              hideHostSelector={inHostContext}
              onConnectHost={async (h) => {
                await sshTransport.connectHost(h.id);
                await refreshAll();
              }}
              onAttachToChat={onAttachToChat}
              onProposeReview={handleProposeReview}
            />
          </div>
        )}
        {tab === 'containers' && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <OpsContainersPanel onAttachToChat={onAttachToChat} />
          </div>
        )}
        {tab === 'logs' && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <OpsLogsCenterPanel onAttachToChat={onAttachToChat} />
          </div>
        )}
        {tab === 'review' && (
          <div className="min-h-0 flex-1">
            <AdversarialReviewPanel
              reviews={reviews}
              activeHostIds={activeTab ? [activeTab.hostId] : []}
              highlightedReviewId={highlightedReviewId}
              onPropose={handleProposeReview}
              onDecide={handleDecideReview}
              onExecuted={refreshAll}
            />
          </div>
        )}
        {tab === 'audit' && (
          <div className="min-h-0 flex-1">
            <SshAuditReplayPanel />
          </div>
        )}
        {tab === 'batch' && (
          <div className="min-h-0 flex-1">
            <SshBatchOpsPanel hosts={hosts} onProposeReview={handleProposeReview} />
          </div>
        )}
        </div>
      </UiWorkbenchShell>

      <SshHostModal
        open={hostModalOpen}
        editing={editingHost}
        allHosts={hosts}
        onClose={() => setHostModalOpen(false)}
        onSave={handleSaveHost}
      />

      <SshKeyManagerModal
        open={keyManagerOpen}
        onClose={() => setKeyManagerOpen(false)}
      />

      <UiModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t('ssh.hosts.importTitle')}
        subtitle={t('ssh.hosts.importHint')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={!importText.trim()}
              data-testid="ssh-import-submit-btn"
              onClick={() => void handleImportConfig()}
              className="h-8 cursor-pointer rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {t('ssh.hosts.import')}
            </button>
          </>
        }
      >
        <UiTextarea
          rows={8}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder={'Host web-prod\n  HostName 10.0.1.10\n  User deploy\n  Port 22'}
          className="font-mono"
        />
      </UiModal>
    </>
  );
}
