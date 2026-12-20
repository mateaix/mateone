import {
  normalizeWorkspaceRelativePath,
  parseLocalFileReference,
  resolveAbsolutePath,
} from '../../lib/localPathLinks';

export type PastedSpecialToken =
  | { kind: 'file'; relPath: string; absPath: string; label: string }
  | { kind: 'session-link'; sessionId: string; url: string };

function unwrapQuotes(text: string): string {
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return text.slice(1, -1).trim();
    }
  }
  return text;
}

export function detectPastedPathOrSessionLink(
  plainText: string,
  workspaceRoot: string,
): PastedSpecialToken | null {
  const trimmed = plainText.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return null;

  const unwrapped = unwrapQuotes(trimmed);
  if (!unwrapped) return null;

  const schemeMatch = /^mateone:\/\/session\/([A-Za-z0-9_-]+)/i.exec(unwrapped);
  if (schemeMatch) {
    return {
      kind: 'session-link',
      sessionId: schemeMatch[1],
      url: unwrapped,
    };
  }

  if (/^https?:\/\//i.test(unwrapped)) {
    try {
      const parsedUrl = new URL(unwrapped);
      const sessionParam = parsedUrl.searchParams.get('session');
      if (
        parsedUrl.pathname.endsWith('/chat') &&
        sessionParam &&
        /^[A-Za-z0-9_-]+$/.test(sessionParam)
      ) {
        return {
          kind: 'session-link',
          sessionId: sessionParam,
          url: unwrapped,
        };
      }
    } catch {
      // ignore invalid URLs
    }
    return null;
  }

  const fileRef = parseLocalFileReference(unwrapped);
  if (!fileRef) return null;

  const normPath = fileRef.path.replace(/\\/g, '/');
  const normRoot = workspaceRoot.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const isAbs = normPath.startsWith('/') || /^[A-Za-z]:\//.test(normPath);

  if (isAbs) {
    const rootPrefix = normRoot.endsWith('/') ? normRoot : `${normRoot}/`;
    if (!normRoot || normRoot === '.' || !normPath.startsWith(rootPrefix)) {
      return null;
    }
  }

  const relPath = normalizeWorkspaceRelativePath(fileRef.path, workspaceRoot);
  if (!relPath || relPath === '.' || relPath.startsWith('..')) return null;

  return {
    kind: 'file',
    relPath,
    absPath: resolveAbsolutePath(fileRef.path, workspaceRoot),
    label: relPath,
  };
}
