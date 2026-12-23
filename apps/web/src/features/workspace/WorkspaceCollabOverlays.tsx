import { useCallback, useState } from 'react';
import { collabHubApi, type SessionThread } from '../../lib/collabHubApi';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import {
  CompanionAtAGlanceDrawer,
  InputHandoffModal,
  SessionThreadSidePanel,
} from './CompanionWorkspacePanels';
import { SessionCollabTeamDrawer } from './SessionCollabTeamDrawer';
import type { DiscoveredLocalModel, SessionMessage } from './workspaceTypes';

export async function createOrOpenThreadForMessage(
  sessionId: string,
  msg: SessionMessage,
): Promise<SessionThread> {
  const cleanPreview = (msg.contentText ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const title = cleanPreview.slice(0, 32) || 'Sub-Thread';
  return collabHubApi.createThread(sessionId, {
    rootMessageId: msg.id,
    title,
    seedText: msg.contentText ?? undefined,
  });
}

export function useWorkspaceCollabPanels() {
  const [collabOpen, setCollabOpen] = useState(false);
  const [glanceOpen, setGlanceOpen] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [activeThread, setActiveThread] = useState<SessionThread | null>(null);

  const openThread = useCallback(async (sessionId: string | null, msg: SessionMessage) => {
    if (!sessionId) return;
    const thread = await createOrOpenThreadForMessage(sessionId, msg);
    setCollabOpen(false);
    setGlanceOpen(false);
    setActiveThread(thread);
  }, []);

  return {
    collabOpen,
    setCollabOpen,
    toggleCollab: () => {
      setGlanceOpen(false);
      setActiveThread(null);
      setCollabOpen((v) => !v);
    },
    glanceOpen,
    setGlanceOpen,
    toggleGlance: () => {
      setCollabOpen(false);
      setActiveThread(null);
      setGlanceOpen((v) => !v);
    },
    handoffOpen,
    setHandoffOpen,
    activeThread,
    setActiveThread,
    openThread,
  };
}

export function WorkspaceCollabOverlays({
  isZh,
  sessionId,
  sessionTitle,
  activeHarness,
  workspaceRoot,
  cliHarnesses,
  cliPrefsMap,
  localModels,
  companionBotId,
  companionBotName,
  panels,
  onQuoteTodo,
  onOpenSession,
  onOpenOrcaTeam,
}: {
  isZh?: boolean;
  sessionId: string | null;
  sessionTitle: string | null;
  activeHarness: string;
  workspaceRoot: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  companionBotId: string | null;
  companionBotName: string;
  panels: ReturnType<typeof useWorkspaceCollabPanels>;
  onQuoteTodo: (text: string) => void;
  onOpenSession?: (sessionId: string) => void;
  onOpenOrcaTeam?: (params: { teamId?: string; newTitle?: string; sessionId?: string | null }) => void;
}) {
  return (
    <>
      <SessionCollabTeamDrawer
        open={panels.collabOpen}
        isZh={isZh}
        sessionId={sessionId}
        sessionTitle={sessionTitle}
        workspaceRoot={workspaceRoot}
        cliHarnesses={cliHarnesses}
        cliPrefsMap={cliPrefsMap}
        localModels={localModels}
        onOpenOrcaTeam={onOpenOrcaTeam}
        onClose={() => panels.setCollabOpen(false)}
      />
      <SessionThreadSidePanel
        open={Boolean(panels.activeThread)}
        isZh={isZh}
        sessionId={sessionId}
        activeThread={panels.activeThread}
        activeHarness={activeHarness}
        workspaceRoot={workspaceRoot}
        cliHarnesses={cliHarnesses}
        cliPrefsMap={cliPrefsMap}
        localModels={localModels}
        onThreadChange={panels.setActiveThread}
        onOpenSession={onOpenSession}
        onClose={() => panels.setActiveThread(null)}
      />
      <CompanionAtAGlanceDrawer
        open={panels.glanceOpen}
        isZh={isZh}
        botId={companionBotId}
        botName={companionBotName}
        onQuoteTodo={onQuoteTodo}
        onClose={() => panels.setGlanceOpen(false)}
      />
      <InputHandoffModal
        open={panels.handoffOpen}
        isZh={isZh}
        sessionId={sessionId}
        botId={companionBotId}
        onClose={() => panels.setHandoffOpen(false)}
      />
    </>
  );
}
