import { useEffect, useState } from 'react';
import { DatabaseConnectorDrawer } from './DatabaseConnectorDrawer';
import { OPEN_DB_DRAWER_EVENT } from './dbApi';

export interface DatabaseWorkbenchViewProps {
  workspaceRoot?: string;
  onAttachToChat?: (prompt: string) => void;
}

export function DatabaseWorkbenchView({
  workspaceRoot,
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
      onAttachToChat={onAttachToChat}
    />
  );
}
