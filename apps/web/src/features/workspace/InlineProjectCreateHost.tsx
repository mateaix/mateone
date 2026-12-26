import { useEffect, useState } from 'react';
import { resolveScenarioApps, type ProjectKind } from '../apps/appsCatalog';
import { CreateProjectModal } from '../projects/CreateProjectModal';
import { WORKSPACE_SWITCH_ROOT_EVENT } from '../projects/projectsStore';
import { setExplicitPureChatMode } from './directoryBrowseAdapter';

export const OPEN_CREATE_PROJECT_EVENT = 'mateone:open-create-project';

export interface OpenCreateProjectDetail {
  appIds?: string[];
  initialKind?: ProjectKind;
  initialName?: string;
}

export function dispatchOpenCreateProject(detail?: OpenCreateProjectDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<OpenCreateProjectDetail>(OPEN_CREATE_PROJECT_EVENT, { detail }));
}

export function InlineProjectCreateHost() {
  const [open, setOpen] = useState(false);
  const [initialKind, setInitialKind] = useState<ProjectKind>('code');
  const [initialAppIds, setInitialAppIds] = useState<string[] | undefined>(undefined);
  const [initialName, setInitialName] = useState('');

  useEffect(() => {
    const onOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<OpenCreateProjectDetail>).detail;
      let appIds = detail?.appIds?.filter(Boolean) ?? [];
      if (appIds.length === 0 && typeof window !== 'undefined') {
        const raw = new URLSearchParams(window.location.search).get('apps');
        if (raw) {
          appIds = raw.split(',').map((s) => s.trim()).filter(Boolean);
        }
      }
      const resolved = resolveScenarioApps(appIds);
      const nextKind =
        detail?.initialKind ??
        resolved[0]?.defaultProjectKind ??
        'code';
      setInitialKind(nextKind);
      setInitialAppIds(appIds.length > 0 ? appIds : undefined);
      setInitialName(detail?.initialName ?? '');
      setOpen(true);
    };
    window.addEventListener(OPEN_CREATE_PROJECT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CREATE_PROJECT_EVENT, onOpen);
  }, []);

  return (
    <CreateProjectModal
      open={open}
      initialKind={initialKind}
      initialAppIds={initialAppIds}
      initialName={initialName}
      onClose={() => setOpen(false)}
      onCreated={(project) => {
        setOpen(false);
        setExplicitPureChatMode(false);
        window.dispatchEvent(
          new CustomEvent(WORKSPACE_SWITCH_ROOT_EVENT, {
            detail: { rootPath: project.rootPath },
          }),
        );
      }}
    />
  );
}
