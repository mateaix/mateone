import { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal as XTerm } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import {
  ChevronDown,
  ChevronUp,
  FolderTree,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { buildSshTerminalSelectionPrompt } from './sshChatPrompts';
import {
  computeReconnectDelayMs,
  MAX_BYTES_PER_FRAME,
  MAX_PENDING_RENDER_BYTES,
  MAX_RECONNECT_ATTEMPTS,
  normalizePasteText,
  trimPendingByteQueue,
} from './sshPerfUtils';
import { base64ToBytes, sshTransport } from './sshTransport';
import { detectClientShortcuts } from './sshTypes';

export interface SshTerminalPaneProps {
  hostId: string;
  hostLabel: string;
  loopback?: boolean;
  visible?: boolean;
  disconnectSignal?: number;
  onToggleSftp?: () => void;
  onProposeReview: (command: string) => void;
  onAttachToChat?: (prompt: string) => void;
}

function readTerminalTheme() {
  const styles = getComputedStyle(document.documentElement);
  const bg = styles.getPropertyValue('--mo-bg-canvas').trim() || '#101214';
  const fg = styles.getPropertyValue('--mo-fg-primary').trim() || '#e6e8ec';
  const isLight =
    bg.toLowerCase().startsWith('#f') ||
    bg.toLowerCase().startsWith('rgb(25') ||
    bg.toLowerCase().startsWith('rgb(24');
  return {
    background: isLight ? '#18181b' : bg,
    foreground: isLight ? '#f4f4f5' : fg,
    cursor: '#10b981',
    selectionBackground: 'rgba(16, 185, 129, 0.3)',
  };
}

export function SshTerminalPane({
  hostId,
  hostLabel,
  loopback = false,
  visible = true,
  disconnectSignal = 0,
  onToggleSftp,
  onProposeReview,
  onAttachToChat,
}: SshTerminalPaneProps) {
  const { t } = useI18n();
  const mountRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const webglRef = useRef<WebglAddon | null>(null);
  const ptyRef = useRef<{
    sendInput: (text: string) => void;
    resize: (cols: number, rows: number) => void;
    close: () => void;
  } | null>(null);

  const [autoCopy, setAutoCopy] = useState(true);
  const autoCopyRef = useRef(true);
  autoCopyRef.current = autoCopy;

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [quickCmd, setQuickCmd] = useState('');
  const [selectedOutput, setSelectedOutput] = useState('');
  const [aiAskOpen, setAiAskOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState('');
  const [rendererMode, setRendererMode] = useState<'webgl' | 'canvas'>('canvas');
  const [droppedCount, setDroppedCount] = useState(0);
  const [connState, setConnState] = useState<'connecting' | 'connected' | 'reconnecting' | 'disconnected'>('connecting');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const lastDisconnectRef = useRef(disconnectSignal);
  const shortcuts = detectClientShortcuts();

  useEffect(() => {
    if (disconnectSignal > lastDisconnectRef.current) {
      lastDisconnectRef.current = disconnectSignal;
      ptyRef.current?.close();
      ptyRef.current = null;
      setConnState('disconnected');
      termRef.current?.writeln('\r\n\x1b[33m[disconnected by operator]\x1b[0m');
    }
  }, [disconnectSignal]);

  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      try {
        fitAddonRef.current?.fit();
        if (termRef.current) {
          ptyRef.current?.resize(termRef.current.cols, termRef.current.rows);
          termRef.current.focus();
        }
      } catch {
        // ignore transient resize when layout settles
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [visible]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const term = new XTerm({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, 'JetBrains Mono', 'DejaVu Sans Mono', ui-monospace, monospace",
      theme: readTerminalTheme(),
      scrollback: 5000,
    });

    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    termRef.current = term;
    fitAddonRef.current = fitAddon;
    searchAddonRef.current = searchAddon;
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.open(el);

    const themeObserver = new MutationObserver(() => {
      try {
        term.options.theme = readTerminalTheme();
      } catch {
        // ignore if disposed
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'style'],
    });

    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        try {
          webgl.dispose();
        } catch {
          // ignore already disposed context
        }
        if (webglRef.current === webgl) {
          webglRef.current = null;
        }
        setRendererMode('canvas');
      });
      term.loadAddon(webgl);
      webglRef.current = webgl;
      setRendererMode('webgl');
    } catch {
      webglRef.current = null;
      setRendererMode('canvas');
    }

    try {
      fitAddon.fit();
    } catch {
      // wait for ResizeObserver
    }

    let cancelled = false;
    let manualClose = false;
    let attempts = 0;
    let reconnectTimer: number | null = null;
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const pendingChunks: Uint8Array[] = [];
    let pendingBytes = 0;
    let rafId: number | null = null;
    let localDropped = 0;
    let lastReportedDropped = 0;

    const flushFrame = () => {
      rafId = null;
      if (cancelled || pendingChunks.length === 0) return;

      const textParts: string[] = [];
      let drained = 0;
      while (pendingChunks.length > 0 && drained < MAX_BYTES_PER_FRAME) {
        const chunk = pendingChunks[0];
        if (drained > 0 && drained + chunk.byteLength > MAX_BYTES_PER_FRAME) {
          break;
        }
        pendingChunks.shift();
        pendingBytes -= chunk.byteLength;
        drained += chunk.byteLength;
        textParts.push(decoder.decode(chunk, { stream: true }));
      }
      if (textParts.length > 0) {
        term.write(textParts.join(''));
      }
      if (pendingChunks.length > 0) {
        rafId = window.requestAnimationFrame(flushFrame);
      }
    };

    const enqueueChunk = (bytes: Uint8Array, backendDropped = 0) => {
      pendingChunks.push(bytes);
      pendingBytes += bytes.byteLength;
      if (pendingBytes > MAX_PENDING_RENDER_BYTES) {
        const trimmed = trimPendingByteQueue(pendingChunks, pendingBytes, MAX_PENDING_RENDER_BYTES);
        pendingBytes = trimmed.totalBytes;
        localDropped += trimmed.droppedChunks;
      }
      const totalDropped = localDropped + backendDropped;
      if (totalDropped !== lastReportedDropped) {
        lastReportedDropped = totalDropped;
        setDroppedCount(totalDropped);
      }
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushFrame);
      }
    };

    const scheduleReconnect = () => {
      if (cancelled || manualClose || attempts >= MAX_RECONNECT_ATTEMPTS) {
        setConnState('disconnected');
        return;
      }
      attempts += 1;
      setReconnectAttempt(attempts);
      setConnState('reconnecting');
      const delay = computeReconnectDelayMs(attempts);
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (!cancelled && !manualClose) {
          connectStream();
        }
      }, delay);
    };

    const syncTerminalSize = () => {
      if (!el || el.clientWidth === 0 || el.clientHeight === 0) return;
      try {
        fitAddon.fit();
        if (term.cols > 0 && term.rows > 0) {
          ptyRef.current?.resize(term.cols, term.rows);
        }
      } catch {
        // ignore transient hidden container resize
      }
    };

    const connectStream = () => {
      setConnState(attempts > 0 ? 'reconnecting' : 'connecting');
      void sshTransport
        .openPtyStream({
          hostId,
          cols: term.cols || 100,
          rows: term.rows || 30,
          loopback,
          onStateChange: (s) => {
            if (cancelled) return;
            if (s === 'connected') {
              attempts = 0;
              setReconnectAttempt(0);
              setConnState('connected');
              syncTerminalSize();
              window.requestAnimationFrame(syncTerminalSize);
            } else if (s === 'connecting') {
              setConnState(attempts > 0 ? 'reconnecting' : 'connecting');
            }
          },
          onBatch: (batch) => {
            if (cancelled) return;
            try {
              const raw = base64ToBytes(batch.dataBase64);
              enqueueChunk(raw, batch.droppedChunks ?? 0);
            } catch {
              // ignore bad base64 chunk
            }
          },
          onClose: () => {
            if (!cancelled && !manualClose) {
              term.writeln('\r\n\x1b[33m[session closed]\x1b[0m');
              scheduleReconnect();
            }
          },
        })
        .then((handle) => {
          if (cancelled || manualClose) {
            handle.close();
            return;
          }
          ptyRef.current = handle;
          syncTerminalSize();
          window.requestAnimationFrame(syncTerminalSize);
        })
        .catch((err) => {
          if (!cancelled && !manualClose) {
            term.writeln(`\x1b[31m[connection error] ${String(err)}\x1b[0m`);
            scheduleReconnect();
          }
        });
    };

    connectStream();

    const dataSub = term.onData((data) => {
      ptyRef.current?.sendInput(data);
    });

    const selSub = term.onSelectionChange(() => {
      const sel = term.getSelection();
      const cleaned = sel.trim();
      setSelectedOutput(cleaned);
      if (!cleaned) setAiAskOpen(false);
      if (!autoCopyRef.current) return;
      if (sel && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(sel).catch(() => undefined);
      }
    });

    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      if (e.type !== 'keydown') return true;
      // Never intercept IME composition keys
      if (e.isComposing || e.keyCode === 229) return true;
      const key = e.key.toLowerCase();
      const copyMod = shortcuts.isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey;
      const pasteMod = shortcuts.isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && e.shiftKey;
      const searchMod = shortcuts.isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && e.shiftKey;

      // Let global quick search (Cmd/Ctrl+K) bubble to app shell instead of leaking ^K
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && key === 'k') {
        return false;
      }
      if (searchMod && key === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        return false;
      }
      if (copyMod && key === 'c') {
        if (shortcuts.isMac || e.shiftKey || term.hasSelection()) {
          const sel = term.getSelection();
          if (sel && navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(sel).catch(() => undefined);
          }
          return false;
        }
        // Win/Linux Ctrl+C without selection passes SIGINT (^C) to remote shell
        return true;
      }
      if (pasteMod && key === 'v') {
        e.preventDefault();
        if (navigator.clipboard?.readText) {
          void navigator.clipboard
            .readText()
            .then((txt) => {
              if (txt) ptyRef.current?.sendInput(normalizePasteText(txt));
            })
            .catch(() => undefined);
        }
        return false;
      }
      return true;
    });

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      if (navigator.clipboard?.readText) {
        void navigator.clipboard
          .readText()
          .then((txt) => {
            if (txt) ptyRef.current?.sendInput(normalizePasteText(txt));
          })
          .catch(() => undefined);
      }
    };
    el.addEventListener('contextmenu', handleContextMenu);

    let resizeTimer: number | null = null;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === 0 || el.clientHeight === 0) return;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        syncTerminalSize();
      }, 50);
    });
    ro.observe(el);

    return () => {
      cancelled = true;
      manualClose = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      pendingChunks.length = 0;
      pendingBytes = 0;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      ro.disconnect();
      themeObserver.disconnect();
      el.removeEventListener('contextmenu', handleContextMenu);
      dataSub.dispose();
      selSub.dispose();
      ptyRef.current?.close();
      ptyRef.current = null;
      termRef.current = null;
      fitAddonRef.current = null;
      searchAddonRef.current = null;
      if (webglRef.current) {
        try {
          webglRef.current.dispose();
        } catch {
          // ignore
        }
        webglRef.current = null;
      }
      term.dispose();
    };
  }, [hostId, loopback, shortcuts.isMac, reconnectNonce]);

  const readRecentTerminalLines = (maxLines = 40): string => {
    const buf = termRef.current?.buffer.active;
    if (!buf) return '';
    const collected: string[] = [];
    for (let i = buf.length - 1; i >= 0 && collected.length < maxLines; i -= 1) {
      const text = buf.getLine(i)?.translateToString(true) ?? '';
      if (text.trim() || collected.length > 0) {
        collected.push(text);
      }
    }
    return collected.reverse().join('\n').trim();
  };

  const sendOutputToAi = (
    snippet: string,
    action: 'troubleshoot' | 'explain' | 'custom',
    customQuestion?: string,
  ) => {
    if (!onAttachToChat || !snippet.trim()) return;
    onAttachToChat(
      buildSshTerminalSelectionPrompt({
        hostLabel,
        hostId,
        snippet,
        action,
        customQuestion,
      }),
    );
    setAiAskOpen(false);
    setAiDraft('');
    setSelectedOutput('');
    termRef.current?.clearSelection();
  };

  const handleSubmitQuick = () => {
    const cmd = quickCmd.trim();
    if (!cmd) return;
    onProposeReview(cmd);
    setQuickCmd('');
  };

  return (
    <div
      data-testid="ssh-terminal-pane"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: '#18181b' }}
    >
      {/* Terminal Header Bar */}
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'rgba(255,255,255,0.08)',
          backgroundColor: 'rgba(255,255,255,0.03)',
          color: '#d4d4d8',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              connState === 'connected'
                ? 'bg-emerald-400'
                : connState === 'reconnecting' || connState === 'connecting'
                  ? 'animate-pulse bg-amber-400'
                  : 'bg-red-400'
            }`}
          />
          <span className="truncate font-mono font-medium">{hostLabel}</span>
          <span className="hidden shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase opacity-75 sm:inline-flex">
            {rendererMode}
          </span>
          {loopback && (
            <span className="hidden shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300 md:inline-flex">
              loopback
            </span>
          )}
          {connState === 'reconnecting' && (
            <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
              {t('ssh.term.reconnecting', { attempt: reconnectAttempt })}
            </span>
          )}
          {connState === 'disconnected' && (
            <button
              type="button"
              onClick={() => setReconnectNonce((n) => n + 1)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300 hover:bg-red-500/30"
            >
              <RefreshCw className="h-2.5 w-2.5" />
              <span>{t('ssh.term.reconnect')}</span>
            </button>
          )}
          {droppedCount > 0 && (
            <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
              -{droppedCount}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <label className="hidden h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded px-1.5 hover:bg-white/10 sm:inline-flex">
            <input
              type="checkbox"
              checked={autoCopy}
              onChange={(e) => setAutoCopy(e.target.checked)}
            />
            <span>{t('ssh.term.selectCopy')}</span>
          </label>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-white/10"
            title={t('ssh.term.search')}
            aria-label={t('ssh.term.search')}
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          {onAttachToChat && (
            <button
              type="button"
              data-testid="ssh-term-send-recent-ai"
              onClick={() => {
                const snippet = selectedOutput || readRecentTerminalLines(40);
                if (snippet) sendOutputToAi(snippet, 'troubleshoot');
                else {
                  onAttachToChat(
                    buildSshTerminalSelectionPrompt({
                      hostLabel,
                      hostId,
                      snippet: '(当前终端暂无输出内容)',
                      action: 'troubleshoot',
                    }),
                  );
                }
              }}
              className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-emerald-500/35 bg-emerald-500/15 px-2 text-emerald-300 hover:bg-emerald-500/25"
              title="将选中文本或最近 40 行终端输出发送给 AI 排查"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>发给 AI</span>
            </button>
          )}
          {onToggleSftp && (
            <button
              type="button"
              onClick={onToggleSftp}
              className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-white/15 px-2 hover:bg-white/10"
            >
              <FolderTree className="h-3 w-3 shrink-0" />
              <span>{t('ssh.term.sftpToggle')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Floating Search Bar */}
      {searchOpen && (
        <div className="flex items-center gap-1.5 border-b border-white/10 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200">
          <Search className="h-3.5 w-3.5 opacity-60" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value) searchAddonRef.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.shiftKey) searchAddonRef.current?.findPrevious(searchQuery);
                else searchAddonRef.current?.findNext(searchQuery);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
              }
            }}
            placeholder={t('ssh.term.search')}
            className="min-w-0 flex-1 bg-transparent outline-none"
          />
          <button
            type="button"
            onClick={() => searchAddonRef.current?.findPrevious(searchQuery)}
            aria-label={t('ssh.term.searchPrev')}
            className="cursor-pointer rounded p-1 hover:bg-white/10"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => searchAddonRef.current?.findNext(searchQuery)}
            aria-label={t('ssh.term.searchNext')}
            className="cursor-pointer rounded p-1 hover:bg-white/10"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            aria-label={t('ssh.term.searchClose')}
            className="cursor-pointer rounded p-1 hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* xterm.js Canvas + Floating Selection AI Bar */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={mountRef} className="min-h-0 flex-1 p-1.5" />
        {onAttachToChat && selectedOutput.length > 0 && (
          <div
            data-testid="ssh-term-ai-selection-bar"
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute bottom-2.5 right-3 z-20 rounded-xl border border-white/15 bg-zinc-900/95 text-[11px] text-zinc-100 shadow-2xl"
          >
            {aiAskOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendOutputToAi(selectedOutput, aiDraft.trim() ? 'custom' : 'troubleshoot', aiDraft);
                }}
                className="flex items-center gap-1.5 p-2"
              >
                <input
                  autoFocus
                  value={aiDraft}
                  onChange={(e) => setAiDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setAiAskOpen(false);
                    }
                  }}
                  placeholder="针对这段终端输出提问... (Enter 发送)"
                  className="w-60 rounded-md border border-white/15 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100 outline-none placeholder:text-zinc-500"
                />
                <button
                  type="submit"
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md bg-emerald-600 px-2 text-[10.5px] font-medium text-white hover:bg-emerald-500"
                >
                  <Send className="h-3 w-3" />
                  <span>发送</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAiAskOpen(false)}
                  className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                  aria-label="取消"
                >
                  <X className="h-3 w-3" />
                </button>
              </form>
            ) : (
              <div className="flex h-8 items-center gap-0.5 px-1.5">
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                  {selectedOutput.split('\n').length}L · {selectedOutput.length}ch
                </span>
                <button
                  type="button"
                  data-testid="ssh-term-selection-troubleshoot"
                  onClick={() => sendOutputToAi(selectedOutput, 'troubleshoot')}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md bg-emerald-600 px-2 text-[10.5px] font-medium text-white hover:bg-emerald-500"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>AI 排查</span>
                </button>
                <button
                  type="button"
                  data-testid="ssh-term-selection-explain"
                  onClick={() => sendOutputToAi(selectedOutput, 'explain')}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] text-zinc-200 hover:bg-white/10"
                >
                  解释输出
                </button>
                <button
                  type="button"
                  data-testid="ssh-term-selection-ask"
                  onClick={() => setAiAskOpen(true)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] text-emerald-300 hover:bg-white/10"
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  <span>提问</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOutput('');
                    setAiAskOpen(false);
                    termRef.current?.clearSelection();
                  }}
                  className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                  aria-label="关闭"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Guarded Command Submission Bar */}
      <div className="flex items-center gap-2 border-t border-white/10 bg-zinc-900/90 px-3 py-2 text-xs">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        <input
          value={quickCmd}
          onChange={(e) => setQuickCmd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSubmitQuick();
          }}
          placeholder={t('ssh.term.quickCmd')}
          className="min-w-0 flex-1 bg-transparent font-mono text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        <button
          type="button"
          disabled={!quickCmd.trim()}
          onClick={handleSubmitQuick}
          className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-amber-500/20 px-3 text-[11px] font-medium text-amber-300 hover:bg-amber-500/30 disabled:opacity-40"
        >
          <span>{t('ssh.term.reviewRun')}</span>
        </button>
      </div>
    </div>
  );
}
