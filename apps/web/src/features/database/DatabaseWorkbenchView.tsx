import { useEffect, useState } from 'react';
import { DatabaseConnectorDrawer } from './DatabaseConnectorDrawer';
import { OPEN_DB_DRAWER_EVENT } from './dbApi';

export interface DatabaseWorkbenchViewProps {
  workspaceRoot?: string;
  onOpenMobileMenu?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  onAttachToChat?: (prompt: string) => void;
}

export function DatabaseWorkbenchView({
  workspaceRoot,
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  onAttachToChat,
}: DatabaseWorkbenchViewProps) {
  const [target, setTarget] = useState<{
    tab?: 'connections' | 'console' | 'inspect' | 'audit';
    connectionId?: string;
    initialSql?: string;
  }>({});

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          tab?: 'connections' | 'console' | 'inspect' | 'audit';
          connectionId?: string;
          initialSql?: string;
        }>
      ).detail;
      if (detail) setTarget(detail);
    };
    window.addEventListener(OPEN_DB_DRAWER_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_DB_DRAWER_EVENT, onOpen);
  }, []);

  return (
    <DatabaseConnectorDrawer
      open
      mode="page"
      initialTab={target.tab ?? 'connections'}
      initialConnectionId={target.connectionId}
      initialSql={target.initialSql}
      onClose={() => {}}
      workspaceRoot={workspaceRoot}
      onOpenMobileMenu={onOpenMobileMenu}
      desktopSidebarCollapsed={desktopSidebarCollapsed}
      onToggleDesktopSidebar={onToggleDesktopSidebar}
      onAttachToChat={onAttachToChat}
    />
  );
}
