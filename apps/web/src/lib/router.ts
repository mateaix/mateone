export const NAV_SECTIONS = [
  'inbox',
  'chat',
  'apps',
  'projects',
  'bots',
  'models',
  'devices',
  'orca',
  'prs',
  'scheduler',
  'goals',
  'memory',
  'im',
  'skills',
  'workflows',
  'admin',
  'settings',
] as const;

export type NavSection = (typeof NAV_SECTIONS)[number];

export const SETTINGS_SECTIONS: readonly NavSection[] = [
  'settings',
  'models',
  'im',
  'devices',
  'memory',
  'admin',
];

const SETTINGS_SECTION_SET = new Set<string>(SETTINGS_SECTIONS);

export function isSettingsSection(section: NavSection): boolean {
  return SETTINGS_SECTION_SET.has(section);
}

const NAV_SECTION_SET = new Set<string>(NAV_SECTIONS);

export function sectionToPath(section: NavSection, sessionId?: string | null): string {
  const base = section === 'orca' ? '/teams' : `/${section}`;
  if (sessionId && section === 'chat') {
    return `${base}?session=${encodeURIComponent(sessionId)}`;
  }
  return base;
}

export function parseSectionFromPath(pathname: string): NavSection {
  const firstSegment = pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? '';
  if (firstSegment === 'plugins' || firstSegment === 'marketplace') {
    return 'skills';
  }
  if (firstSegment === 'automations') {
    return 'scheduler';
  }
  if (firstSegment === 'teams') {
    return 'orca';
  }
  if (NAV_SECTION_SET.has(firstSegment)) {
    return firstSegment as NavSection;
  }
  return 'chat';
}

export function parseSessionIdFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const sid = params.get('session');
    return sid && sid.trim() ? sid.trim() : null;
  } catch {
    return null;
  }
}
