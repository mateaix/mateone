export const NAV_SECTIONS = [
  'inbox',
  'chat',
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

const NAV_SECTION_SET = new Set<string>(NAV_SECTIONS);

export function sectionToPath(section: NavSection, sessionId?: string | null): string {
  const base = `/${section}`;
  if (sessionId && section === 'chat') {
    return `${base}?session=${encodeURIComponent(sessionId)}`;
  }
  return base;
}

export function parseSectionFromPath(pathname: string): NavSection {
  const firstSegment = pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? '';
  if (NAV_SECTION_SET.has(firstSegment)) {
    return firstSegment as NavSection;
  }
  return 'inbox';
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
