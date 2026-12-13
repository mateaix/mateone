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

export function sectionToPath(section: NavSection): string {
  return `/${section}`;
}

export function parseSectionFromPath(pathname: string): NavSection {
  const firstSegment = pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? '';
  if (NAV_SECTION_SET.has(firstSegment)) {
    return firstSegment as NavSection;
  }
  return 'inbox';
}
