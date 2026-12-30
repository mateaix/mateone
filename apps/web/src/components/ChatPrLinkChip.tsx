import { useEffect, useState } from 'react';
import {
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
} from 'lucide-react';
import { openExternalUrl } from '../lib/externalLink';
import { getStoredWorkspaceRoot } from '../features/workspace/workspaceTypes';
import {
  openGitStudio,
  resolvePrByUrl,
  type ParsedPrUrl,
  type PrStateKind,
  type ResolvePrUrlResponse,
} from '../features/git-studio/gitStudioApi';

const resolveCache = new Map<string, ResolvePrUrlResponse>();
const inflight = new Map<string, Promise<ResolvePrUrlResponse>>();

function loadCached(url: string): Promise<ResolvePrUrlResponse> {
  const existing = resolveCache.get(url);
  if (existing) return Promise.resolve(existing);
  const pending = inflight.get(url);
  if (pending) return pending;
  const p = resolvePrByUrl(url)
    .then((res) => {
      resolveCache.set(url, res);
      inflight.delete(url);
      return res;
    })
    .catch((err) => {
      inflight.delete(url);
      throw err;
    });
  inflight.set(url, p);
  return p;
}

function stateVisual(state?: PrStateKind): {
  icon: typeof GitPullRequest;
  iconColor: string;
  borderColor: string;
  bgColor: string;
  fgColor: string;
} {
  switch (state) {
    case 'merged':
      return {
        icon: GitMerge,
        iconColor: 'var(--mo-tone-violet-icon)',
        borderColor: 'var(--mo-tone-violet-border)',
        bgColor: 'var(--mo-bg-surface)',
        fgColor: 'var(--mo-fg-primary)',
      };
    case 'closed':
      return {
        icon: GitPullRequestClosed,
        iconColor: 'var(--mo-tone-danger-icon)',
        borderColor: 'var(--mo-tone-danger-border)',
        bgColor: 'var(--mo-bg-surface)',
        fgColor: 'var(--mo-fg-primary)',
      };
    case 'draft':
      return {
        icon: GitPullRequestDraft,
        iconColor: 'var(--mo-tone-neutral-icon)',
        borderColor: 'var(--mo-tone-neutral-border)',
        bgColor: 'var(--mo-tone-neutral-well)',
        fgColor: 'var(--mo-tone-neutral-fg)',
      };
    case 'open':
    default:
      return {
        icon: GitPullRequest,
        iconColor: 'var(--mo-tone-success-icon)',
        borderColor: 'var(--mo-tone-success-border)',
        bgColor: 'var(--mo-bg-surface)',
        fgColor: 'var(--mo-fg-primary)',
      };
  }
}

export function ChatPrLinkChip({
  prRef,
  label,
}: {
  prRef: ParsedPrUrl;
  label?: string;
}) {
  const [resolved, setResolved] = useState<ResolvePrUrlResponse | null>(
    () => resolveCache.get(prRef.url) ?? null,
  );

  useEffect(() => {
    let cancelled = false;
    if (resolveCache.has(prRef.url)) return;
    void loadCached(prRef.url)
      .then((res) => {
        if (!cancelled) setResolved(res);
      })
      .catch(() => {
        // Silent fallback — keep clean clickable chip
      });
    return () => {
      cancelled = true;
    };
  }, [prRef.url]);

  const vis = stateVisual(resolved?.summary?.state);
  const Icon = vis.icon;
  const shortRepo = `${prRef.owner}/${prRef.repo} #${prRef.number}`;
  const displayLabel = resolved?.summary?.title
    ? `#${prRef.number} ${resolved.summary.title}`
    : label && label !== prRef.url
      ? label
      : shortRepo;

  return (
    <span
      className="my-0.5 inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-0.5 align-middle text-[12px] font-medium"
      style={{
        backgroundColor: vis.bgColor,
        borderColor: vis.borderColor,
        color: vis.fgColor,
      }}
      data-testid="chat-pr-link-chip"
    >
      <button
        type="button"
        onClick={() => {
          const root = getStoredWorkspaceRoot();
          openGitStudio({
            rootPath: root && root !== '.' ? root : '',
            tab: 'pr',
            prNumber: prRef.number,
            prUrl: prRef.url,
          });
        }}
        className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left hover:underline"
        title={`${shortRepo} — Click to open in PR Workbench`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: vis.iconColor }} />
        <span className="truncate max-w-[280px]">{displayLabel}</span>
      </button>
      <button
        type="button"
        onClick={() => void openExternalUrl(prRef.url)}
        className="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded opacity-65 transition hover:opacity-100"
        title={prRef.url}
        aria-label={prRef.url}
      >
        <ExternalLink className="h-3 w-3" />
      </button>
    </span>
  );
}
