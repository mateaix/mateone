import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { useI18n } from '../../i18n';
import { fuzzyFindWorkspaceFiles } from '../../lib/localRuntime';
import { normalizeBotProfile } from '../bots/companionTypes';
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
  paletteFiles: FileEntry[];
  workspaceRoot?: string;
  activeHarness: string;
  selectSession: (sid: string | null) => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorTab: (tab: 'files' | 'diff' | 'terminal') => void;
  handleHandoff: (targetHarness: string) => Promise<void>;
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
    paletteFiles,
    workspaceRoot,
    activeHarness,
    selectSession,
    setInspectorOpen,
    setInspectorTab,
    handleHandoff,
    handleSendStream,
  } = params;
  const { t } = useI18n();

  const [paletteIndex, setPaletteIndex] = useState(0);
  const [fuzzyFiles, setFuzzyFiles] = useState<AtResourceItem[]>([]);

  const handleAttachLocalFiles = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const additions: AttachedContextChip[] = [];
      for (const file of Array.from(fileList).slice(0, 5)) {
        const content = (await file.text()).slice(0, 64 * 1024);
        additions.push({
          key: `local-file:${file.name}:${file.size}`,
          type: 'local-file',
          label: file.name,
          content,
        });
      }
      setAttachedChips((prev) => {
        const existing = new Set(prev.map((c) => c.key));
        return [...prev, ...additions.filter((a) => !existing.has(a.key))];
      });
    },
    [setAttachedChips],
  );

  const trigger = useMemo(() => detectComposerTrigger(draft, caretPos), [draft, caretPos]);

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
        subtitle: `${norm.avatar.emoji ? `${norm.avatar.emoji} ` : ''}${b.defaultHarness}${b.defaultModel ? ` · ${b.defaultModel}` : ''}`,
        content: b.rolePrompt ?? undefined,
      }));
    const memItems: AtResourceItem[] = memories.map((m) => ({
      key: `memory:${m.id}`,
      type: 'memory',
      name: m.title,
      relPath: `memory/${m.scope}/${m.title}`,
      subtitle: m.scope,
      content: m.content,
    }));
    return [...fixed, ...fileItems, ...botItems, ...memItems];
  }, [paletteFiles, fuzzyFiles, bots, memories]);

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

    if (cmd.actionKind === 'action') {
      if (cmd.name === 'new') {
        selectSession(null);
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
      } else if (cmd.name === 'clear') {
        setDraft('');
        setCaretPos(0);
        setQuotedText(null);
        setAttachedChips([]);
        focusComposerAt(0);
        void handleSendStream('/clear');
        return;
      } else if (cmd.name === 'handoff') {
        const idx = HARNESS_OPTIONS.findIndex((h) => h.id === activeHarness);
        const nextH = HARNESS_OPTIONS[(idx + 1) % HARNESS_OPTIONS.length];
        void handleHandoff(nextH.id);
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
      label: item.name,
      path: item.type === 'file' ? item.relPath : undefined,
      content: item.content,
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
    handleSelectSlash,
    handleSelectAt,
    insertComposerChar,
  };
}
