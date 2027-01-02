export function resolveSshTabCloseOnModW(params: {
  activeTermTabId: string | null;
  secondaryTermTabId: string | null;
  focusedPane: 'primary' | 'secondary' | null;
}): string | null {
  if (params.focusedPane === 'secondary' && params.secondaryTermTabId) {
    return params.secondaryTermTabId;
  }
  return params.activeTermTabId;
}
