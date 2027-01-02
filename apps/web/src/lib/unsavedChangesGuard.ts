interface DirtyFormGuardEntry {
  isDirty: () => boolean;
  message: string;
}

const guards = new Map<string, DirtyFormGuardEntry>();

export function registerDirtyFormGuard(
  id: string,
  isDirty: () => boolean,
  message: string,
): () => void {
  guards.set(id, { isDirty, message });
  return () => {
    guards.delete(id);
  };
}

export function getActiveDirtyGuardMessage(): string | null {
  for (const entry of guards.values()) {
    try {
      if (entry.isDirty()) return entry.message;
    } catch {
      // ignore guard evaluation errors
    }
  }
  return null;
}

export function confirmNavigationIfDirty(
  confirmFn?: (message: string) => boolean,
): boolean {
  const message = getActiveDirtyGuardMessage();
  if (!message) return true;
  if (confirmFn) return confirmFn(message);
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return window.confirm(message);
  }
  return true;
}

export function resetDirtyFormGuards(): void {
  guards.clear();
}
