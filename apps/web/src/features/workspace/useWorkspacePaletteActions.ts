import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { useI18n } from '../../i18n';
import {
  formatAttachmentSize,
  isLikelyBinaryFileName,
  readDroppedLocalFiles,
} from '../../lib/desktopDragDrop';
import { fuzzyFindWorkspaceFiles } from '../../lib/localRuntime';
import { normalizeBotProfile } from '../bots/companionTypes';
import {
  isImageFile,
  MAX_IMAGES_PER_TURN,
  readAndStageImageFile,
} from './composerImages';
import {
  buildPastedTextChip,
  MAX_PASTED_TEXT_CHIPS,
} from './composerLongPaste';
import {
  detectComposerTrigger,
  filterAtResources,
  mergeAndFilterSlashCommands,
  replaceTriggerRange,
  type AtResourceItem,
  type AttachedContextChip,
  type BotSummary,
  type MemorySummary,
  type SkillSummary,
  type SlashCommandItem,
} from './composerPalette';
import {
  listDbConnections,
  OPEN_DB_DRAWER_EVENT,
  openDbDrawer,
  type DbConnectionAsset,
} from '../database/dbApi';
import { DB_ENGINE_META } from '../database/icons/dbIcons';
import { normalizeMcpDisplayEndpoint } from '../marketplace/skillMarkdownParser';
import {
  buildMcpServerChip,
  buildMcpToolChip,
  buildSkillChip,
  type LiveMcpToolSummary,
  type McpServerSummary,
} from './skillMcpContext';
import { HARNESS_OPTIONS, type FileEntry } from './workspaceTypes';

export function useWorkspacePaletteActions(params: {
  draft: string;
  caretPos: number;
  setDraft: (val: string) => void;
  setCaretPos: (pos: number) => void;
  setQuotedText: (val: string | null) => void;
  setAttachedChips: React.Dispatch<React.SetStateAction<AttachedContextChip[]>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  skills: SkillSummary[];
  bots: BotSummary[];
  memories: MemorySummary[];
  mcpServers?: McpServerSummary[];
  liveMcpTools?: LiveMcpToolSummary[];
  liveMcpBaseUrl?: string;
  paletteFiles: FileEntry[];
  workspaceRoot?: string;
  activeHarness: string;
  selectSession: (sid: string | null) => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorTab: (tab: 'files' | 'diff' | 'terminal') => void;
  handleHandoff: (targetHarness: string) => Promise<void>;
  onOpenHandoffModal?: () => void;
  onOpenWorkflowRunner?: (query?: string) => void;
  handleSendStream: (promptOverride?: string, extraChips?: AttachedContextChip[]) => Promise<void>;
}) {
  const {
    draft,
    caretPos,
    setDraft,
    setCaretPos,
    setQuotedText,
    setAttachedChips,
    textareaRef,
    skills,
    bots,
    memories,
    mcpServers = [],
    liveMcpTools = [],
    liveMcpBaseUrl = 'http://127.0.0.1:8084',
    paletteFiles,
    workspaceRoot,
    activeHarness,
    selectSession,
    setInspectorOpen,
    setInspectorTab,
    handleHandoff,
    onOpenHandoffModal,
    onOpenWorkflowRunner,
    handleSendStream,
  } = params;
  const { t } = useI18n();

  const [paletteIndex, setPaletteIndex] = useState(0);
  const [fuzzyFiles, setFuzzyFiles] = useState<AtResourceItem[]>([]);
  const [dbConnections, setDbConnections] = useState<DbConnectionAsset[]>([]);
  const [dbFetchedAt, setDbFetchedAt] = useState(0);
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const clearAttachmentNotice = useCallback(() => setAttachmentNotice(null), []);

  useEffect(() => {
    const onRefreshDb = () => setDbFetchedAt(0);
    window.addEventListener(OPEN_DB_DRAWER_EVENT, onRefreshDb);
    return () => window.removeEventListener(OPEN_DB_DRAWER_EVENT, onRefreshDb);
  }, []);

  const handleAttachPastedText = useCallback(
    (text: string) => {
      if (!text) return;
      let hitLimit = false;
      setAttachedChips((prev) => {
        const count = prev.filter((c) => c.type === 'pasted-text').length;
        if (count >= MAX_PASTED_TEXT_CHIPS) {
          hitLimit = true;
          return prev;
        }
        return [...prev, buildPastedTextChip(text, count)];
      });
      if (hitLimit) {
        setAttachmentNotice(t('composer.pastedTextLimitReached', { max: MAX_PASTED_TEXT_CHIPS }));
      } else {
        setAttachmentNotice(null);
      }
    },
    [setAttachedChips, t],
  );

  const handleAttachLocalFiles = useCallback(
    async (fileList: FileList | File[] | null) => {
      if (!fileList || fileList.length === 0) return;
      const incoming = Array.from(fileList);
      const imageFiles = incoming.filter(isImageFile);
      const textFiles = incoming.filter((f) => !isImageFile(f));
      const notices: string[] = [];
      const additions: AttachedContextChip[] = [];

      if (imageFiles.length > 0) {
        if (imageFiles.length > MAX_IMAGES_PER_TURN) {
          notices.push(t('composer.imageLimitReached', { max: MAX_IMAGES_PER_TURN }));
        }
        for (const imgFile of imageFiles.slice(0, MAX_IMAGES_PER_TURN)) {
          const staged = await readAndStageImageFile(imgFile);
          if (staged.ok) {
            additions.push(staged.chip);
          } else if (staged.reason === 'too-large') {
            notices.push(t('composer.imageTooLarge', { name: staged.fileName }));
          } else if (staged.reason === 'unsupported') {
            notices.push(t('composer.imageUnsupported', { name: staged.fileName }));
          } else {
            notices.push(t('composer.imageReadFailed', { name: staged.fileName }));
          }
        }
      }

      for (const file of textFiles.slice(0, 10)) {
        if (isLikelyBinaryFileName(file.name)) {
          additions.push({
            key: `local-file:${file.name}:${file.size}`,
            type: 'local-file',
            label: file.name,
            sizeBytes: file.size,
            content: `[Binary attachment: ${file.name} (${formatAttachmentSize(file.size)})]`,
          });
          continue;
        }
        const headBuf = new Uint8Array(await file.slice(0, 8192).arrayBuffer());
        if (headBuf.includes(0)) {
          additions.push({
            key: `local-file:${file.name}:${file.size}`,
            type: 'local-file',
            label: file.name,
            sizeBytes: file.size,
            content: `[Binary attachment: ${file.name} (${formatAttachmentSize(file.size)})]`,
          });
          continue;
        }
        const content = (await file.text()).slice(0, 64 * 1024);
        additions.push({
          key: `local-file:${file.name}:${file.size}`,
          type: 'local-file',
          label: file.name,
          sizeBytes: file.size,
          lineCount: content ? content.split(/\r?\n/).length : 0,
          content,
        });
      }

      if (additions.length > 0) {
        let hitImageLimit = false;
        setAttachedChips((prev) => {
          const existing = new Set(prev.map((c) => c.key));
          let imageSlots = Math.max(0, MAX_IMAGES_PER_TURN - prev.filter((c) => c.type === 'image').length);
          const accepted: AttachedContextChip[] = [];
          for (const item of additions) {
            if (existing.has(item.key)) continue;
            if (item.type === 'image') {
              if (imageSlots <= 0) {
                hitImageLimit = true;
                continue;
              }
              imageSlots -= 1;
            }
            accepted.push(item);
          }
          if (hitImageLimit) {
            setAttachmentNotice(t('composer.imageLimitReached', { max: MAX_IMAGES_PER_TURN }));
          }
          return accepted.length > 0 ? [...prev, ...accepted] : prev;
        });
      }
      if (notices.length > 0) {
        setAttachmentNotice(notices[0]);
      } else if (additions.length > 0) {
        setAttachmentNotice(null);
      }
    },
    [setAttachedChips, t],
  );

  const handleAttachDroppedPaths = useCallback(
    async (paths: string[]) => {
      if (!paths || paths.length === 0) return;
      const payloads = await readDroppedLocalFiles(paths);
      if (payloads.length === 0) return;

      const notices: string[] = [];
      const additions: AttachedContextChip[] = [];

      for (const item of payloads) {
        if (item.kind === 'image' && item.dataUrl) {
          additions.push({
            key: `image:${item.path}:${item.sizeBytes}`,
            type: 'image',
            label: item.name,
            path: item.path,
            mimeType: item.mimeType ?? 'image/png',
            dataUrl: item.dataUrl,
            sizeBytes: item.sizeBytes,
          });
        } else if (item.kind === 'image-too-large') {
          notices.push(t('composer.imageTooLarge', { name: item.name }));
        } else if (item.kind === 'text') {
          additions.push({
            key: `local-file:${item.path}:${item.sizeBytes}`,
            type: 'local-file',
            label: item.name,
            path: item.path,
            sizeBytes: item.sizeBytes,
            lineCount: item.lineCount ?? undefined,
            content: item.content ?? '',
          });
        } else if (item.kind === 'binary') {
          additions.push({
            key: `local-file:${item.path}:${item.sizeBytes}`,
            type: 'local-file',
            label: item.name,
            path: item.path,
            sizeBytes: item.sizeBytes,
            content: `[Binary attachment: ${item.name} (${formatAttachmentSize(item.sizeBytes)})]`,
          });
        } else if (item.kind === 'directory') {
          additions.push({
            key: `local-file:${item.path}:dir`,
            type: 'local-file',
            label: item.name,
            path: item.path,
            content: `[Local folder: ${item.name}]`,
          });
        }
      }

      if (additions.length > 0) {
        let hitImageLimit = false;
        setAttachedChips((prev) => {
          const existing = new Set(prev.map((c) => c.key));
          let imageSlots = Math.max(0, MAX_IMAGES_PER_TURN - prev.filter((c) => c.type === 'image').length);
          const accepted: AttachedContextChip[] = [];
          for (const item of additions) {
            if (existing.has(item.key)) continue;
            if (item.type === 'image') {
              if (imageSlots <= 0) {
                hitImageLimit = true;
                continue;
              }
              imageSlots -= 1;
            }
            accepted.push(item);
          }
          if (hitImageLimit) {
            setAttachmentNotice(t('composer.imageLimitReached', { max: MAX_IMAGES_PER_TURN }));
          }
          return accepted.length > 0 ? [...prev, ...accepted] : prev;
        });
      }
      if (notices.length > 0) {
        setAttachmentNotice(notices[0]);
      } else if (additions.length > 0) {
        setAttachmentNotice(null);
      }
    },
    [setAttachedChips, t],
  );

  const trigger = useMemo(() => detectComposerTrigger(draft, caretPos), [draft, caretPos]);

  useEffect(() => {
    if (trigger.kind !== 'at') return;
    if (Date.now() - dbFetchedAt < 15_000) return;
    let cancelled = false;
    const ctrl = new AbortController();
    void listDbConnections(ctrl.signal)
      .then((list) => {
        if (cancelled) return;
        setDbConnections(Array.isArray(list) ? list : []);
        setDbFetchedAt(Date.now());
      })
      .catch(() => {
        if (!cancelled) setDbFetchedAt(Date.now());
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [trigger.kind, dbFetchedAt]);

  useEffect(() => {
    const query = trigger.kind === 'at' ? trigger.query.trim() : '';
    const root = workspaceRoot?.trim() ?? '';
    if (trigger.kind !== 'at' || !query || !root) {
      setFuzzyFiles([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void fuzzyFindWorkspaceFiles(root, query, 16)
        .then((matches) => {
          if (cancelled) return;
          setFuzzyFiles(
            matches.map((m) => ({
              key: `file:${m.relativePath}`,
              type: 'file' as const,
              name: m.relativePath.split('/').pop() || m.relativePath,
              relPath: m.relativePath,
              subtitle: m.relativePath,
            })),
          );
        })
        .catch(() => {
          if (!cancelled) setFuzzyFiles([]);
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trigger, workspaceRoot]);

  const slashItems = useMemo(() => {
    if (trigger.kind !== 'slash') return [];
    return mergeAndFilterSlashCommands(skills, trigger.query);
  }, [trigger, skills]);

  const atCatalog = useMemo<AtResourceItem[]>(() => {
    const fixed: AtResourceItem[] = [
      {
        key: 'git-diff:workspace',
        type: 'git-diff',
        name: 'git-diff',
        relPath: 'git-diff',
        subtitle: 'Current working tree diff',
      },
    ];
    const fileItems: AtResourceItem[] = [];
    const seenFileKeys = new Set<string>();
    for (const f of paletteFiles) {
      const key = `file:${f.relativePath}`;
      seenFileKeys.add(key);
      fileItems.push({
        key,
        type: 'file',
        name: f.name,
        relPath: f.relativePath,
        subtitle: f.relativePath,
      });
    }
    for (const f of fuzzyFiles) {
      if (!seenFileKeys.has(f.key)) {
        seenFileKeys.add(f.key);
        fileItems.push(f);
      }
    }
    const botItems: AtResourceItem[] = bots
      .map((b) => ({ raw: b, norm: normalizeBotProfile(b) }))
      .filter(({ norm }) => norm.avatar.status === 'active')
      .map(({ raw: b, norm }) => ({
        key: `bot:${b.id}`,
        type: 'bot',
        name: b.name,
        relPath: `bot/${b.name}`,
        subtitle: `${b.defaultHarness === 'auto' ? t('bots.engineAutoLabel') : b.defaultHarness}${b.defaultModel ? ` · ${b.defaultModel}` : ''}`,
        content: b.rolePrompt ?? undefined,
        avatarEmoji: norm.avatar.emoji,
        avatarColor: norm.avatar.color,
      }));
    const memItems: AtResourceItem[] = memories.map((m) => ({
      key: `memory:${m.id}`,
      type: 'memory',
      name: m.title,
      relPath: `memory/${m.scope}/${m.title}`,
      subtitle: m.scope,
      content: m.content,
    }));
    const skillItems: AtResourceItem[] = skills.map((s) => {
      const chip = buildSkillChip(s);
      return {
        key: chip.key,
        type: 'skill',
        name: s.name,
        relPath: chip.label,
        subtitle: s.summary || chip.label,
        content: s.contentMarkdown,
      };
    });
    const mcpItems: AtResourceItem[] = [
      ...liveMcpTools.map((tl) => {
        const chip = buildMcpToolChip(tl, liveMcpBaseUrl);
        return {
          key: chip.key,
          type: 'mcp' as const,
          name: tl.name,
          relPath: chip.label,
          subtitle: tl.description || 'MCP Tool',
          content: chip.content,
        };
      }),
      ...mcpServers
        .filter((sv) => sv.enabled)
        .map((sv) => {
          const normalizedSv = {
            ...sv,
            endpointOrCommand: normalizeMcpDisplayEndpoint(sv, liveMcpBaseUrl),
          };
          const chip = buildMcpServerChip(normalizedSv);
          return {
            key: chip.key,
            type: 'mcp' as const,
            name: normalizedSv.name,
            relPath: chip.label,
            subtitle: `${normalizedSv.transport} · ${normalizedSv.endpointOrCommand}`,
            content: chip.content,
          };
        }),
    ];
    const dbItems: AtResourceItem[] = dbConnections.map((c) => {
      const engineLabel = DB_ENGINE_META[c.engine]?.label ?? c.engine;
      const target = c.database || c.host || c.filePath || '';
      return {
        key: `db:${c.id}`,
        type: 'db',
        name: `db:${c.name}`,
        relPath: c.name,
        connectionId: c.id,
        engine: c.engine,
        environment: c.environment,
        readOnly: c.readOnlyLock,
        subtitle: `${engineLabel} · ${c.environment.toUpperCase()}${c.readOnlyLock ? ' · 只读' : ''}${target ? ` · ${target}` : ''}`,
      };
    });
    return [...fixed, ...dbItems, ...fileItems, ...botItems, ...skillItems, ...mcpItems, ...memItems];
  }, [paletteFiles, fuzzyFiles, dbConnections, bots, skills, mcpServers, liveMcpTools, liveMcpBaseUrl, memories, t]);

  const atItems = useMemo(() => {
    if (trigger.kind !== 'at') return [];
    return filterAtResources(atCatalog, trigger.query, 12);
  }, [trigger, atCatalog]);

  useEffect(() => {
    setPaletteIndex(0);
  }, [trigger.kind, trigger.kind !== 'none' ? trigger.query : '']);

  const focusComposerAt = useCallback(
    (pos: number) => {
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(pos, pos);
        }
      }, 0);
    },
    [textareaRef],
  );

  const handleSelectSlash = (cmd: SlashCommandItem) => {
    if (trigger.kind !== 'slash') return;
    const { nextText, nextCaret } = replaceTriggerRange(draft, trigger, '');

    if (cmd.category === 'skill' && cmd.skill) {
      const chip = buildSkillChip(cmd.skill);
      setAttachedChips((prev) => (prev.some((c) => c.key === chip.key) ? prev : [...prev, chip]));
      setDraft(nextText);
      setCaretPos(nextCaret);
      focusComposerAt(nextCaret);
      return;
    }

    if (cmd.actionKind === 'action') {
      if (cmd.name === 'new') {
        selectSession(null);
        return;
      }
      if (cmd.name === 'app') {
        setDraft(nextText);
        setCaretPos(nextCaret);
        window.dispatchEvent(
          new CustomEvent('mateone:attach-context', { detail: { skillSlug: 'app-creator' } }),
        );
        focusComposerAt(nextCaret);
        return;
      }
      if (cmd.name === 'files') {
        setInspectorOpen(true);
        setInspectorTab('files');
      } else if (cmd.name === 'diff') {
        setInspectorOpen(true);
        setInspectorTab('diff');
      } else if (cmd.name === 'terminal') {
        setInspectorOpen(true);
        setInspectorTab('terminal');
      } else if (cmd.name === 'workflow') {
        onOpenWorkflowRunner?.(nextText.trim() || undefined);
        setDraft('');
        setCaretPos(0);
        focusComposerAt(0);
        return;
      } else if (cmd.name === 'db') {
        openDbDrawer({ tab: 'connections' });
        setDraft(nextText);
        setCaretPos(nextCaret);
        focusComposerAt(nextCaret);
        return;
      } else if (cmd.name === 'compact') {
        const focusNote = nextText.trim() || undefined;
        window.dispatchEvent(
          new CustomEvent('mateone:trigger-context-compact', {
            detail: { focusInstruction: focusNote },
          }),
        );
        setDraft('');
        setCaretPos(0);
        focusComposerAt(0);
        return;
      } else if (cmd.name === 'clear') {
        setDraft('');
        setCaretPos(0);
        setQuotedText(null);
        setAttachedChips([]);
        focusComposerAt(0);
        void handleSendStream('/clear');
        return;
      } else if (cmd.name === 'handoff') {
        if (onOpenHandoffModal) {
          onOpenHandoffModal();
        } else {
          const idx = HARNESS_OPTIONS.findIndex((h) => h.id === activeHarness);
          const nextH = HARNESS_OPTIONS[(idx + 1) % HARNESS_OPTIONS.length];
          void handleHandoff(nextH.id);
        }
      } else if (cmd.name === 'review') {
        setDraft(nextText);
        setCaretPos(nextCaret);
        void handleSendStream(t('palette.cmd.review.prompt'), [
          { key: 'git-diff:workspace', type: 'git-diff', label: 'git-diff' },
        ]);
        return;
      }
      setDraft(nextText);
      setCaretPos(nextCaret);
      focusComposerAt(nextCaret);
      return;
    }

    const inserted = `${cmd.templateKey ? t(cmd.templateKey) : (cmd.template ?? '')}`;
    const res = replaceTriggerRange(draft, trigger, inserted);
    setDraft(res.nextText);
    setCaretPos(res.nextCaret);
    focusComposerAt(res.nextCaret);
  };

  const handleSelectAt = (item: AtResourceItem) => {
    if (trigger.kind !== 'at') return;
    const chip: AttachedContextChip = {
      key: item.key,
      type: item.type,
      label: item.type === 'skill' || item.type === 'mcp' || item.type === 'db' ? item.relPath : item.name,
      path: item.type === 'file' ? item.relPath : item.type === 'skill' || item.type === 'mcp' ? item.subtitle : undefined,
      content: item.content,
      connectionId: item.connectionId,
      engine: item.engine,
      environment: item.environment,
      readOnly: item.readOnly,
    };
    setAttachedChips((prev) => (prev.some((c) => c.key === chip.key) ? prev : [...prev, chip]));
    const { nextText, nextCaret } = replaceTriggerRange(draft, trigger, '');
    setDraft(nextText);
    setCaretPos(nextCaret);
    focusComposerAt(nextCaret);
  };

  const insertComposerChar = (prefixChar: '/' | '@') => {
    const needsSpace = draft.length > 0 && !/\s$/.test(draft.slice(0, caretPos));
    const insertion = `${needsSpace ? ' ' : ''}${prefixChar}`;
    const head = draft.slice(0, caretPos);
    const tail = draft.slice(caretPos);
    const nextText = `${head}${insertion}${tail}`;
    const nextCaret = head.length + insertion.length;
    setDraft(nextText);
    setCaretPos(nextCaret);
    focusComposerAt(nextCaret);
  };

  return {
    paletteIndex,
    setPaletteIndex,
    trigger,
    slashItems,
    atItems,
    handleAttachLocalFiles,
    handleAttachDroppedPaths,
    handleAttachPastedText,
    attachmentNotice,
    clearAttachmentNotice,
    handleSelectSlash,
    handleSelectAt,
    insertComposerChar,
  };
}
