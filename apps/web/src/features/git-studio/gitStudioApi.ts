import { getConnectionConfig } from '../../lib/connection';

export type GitStudioTab = 'commit' | 'log' | 'reader' | 'pr';

export const OPEN_GIT_STUDIO_EVENT = 'mateone:open-git-studio';

export interface CodeSnippetPayload {
  code: string;
  language?: string;
  suggestedPath?: string;
  title?: string;
  dataUrl?: string;
  sizeBytes?: number;
}

export interface OpenGitStudioDetail {
  rootPath: string;
  tab?: GitStudioTab;
  path?: string | null;
  paths?: string[];
  openNonce?: number;
  line?: number;
  commitOid?: string;
  preferredFilePath?: string;
  prNumber?: number;
  prUrl?: string;
  snippet?: CodeSnippetPayload;
  previewMode?: boolean;
  previewMarkdown?: boolean;
  returnSessionId?: string | null;
}

export function openGitStudio(detail: OpenGitStudioDetail): void {
  if (typeof window === 'undefined') return;
  if (detail.rootPath && detail.rootPath.trim() && detail.rootPath.trim() !== '.') {
    prefetchGitStatus(detail.rootPath.trim());
  }
  window.dispatchEvent(new CustomEvent<OpenGitStudioDetail>(OPEN_GIT_STUDIO_EVENT, { detail }));
}

export function getGitStudioRuntimeBase(): string {
  const base = getConnectionConfig().localRuntimeUrl || 'http://127.0.0.1:8082';
  return base.replace(/\/+$/, '');
}

const DEFAULT_REQ_TIMEOUT_MS = 25_000;

async function reqJson<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const url = `${getGitStudioRuntimeBase()}${path}`;
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timeoutId = globalThis.setTimeout(
    () => controller.abort(),
    init?.timeoutMs ?? DEFAULT_REQ_TIMEOUT_MS,
  );
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const errMsg =
        data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
          ? (data as { error: string }).error
          : text || `HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return data as T;
  } finally {
    globalThis.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
    || (err instanceof Error && err.name === 'AbortError');
}

export type FileChangeKind =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'untracked'
  | 'conflicted'
  | 'typeChanged';

export interface StatusFileEntry {
  path: string;
  oldPath?: string;
  kind: FileChangeKind;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
  unstaged: boolean;
  conflicted: boolean;
  untracked: boolean;
}

export interface GitStatusResponse {
  rootPath: string;
  isGitRepo: boolean;
  repoRoot?: string;
  branch?: string;
  headOid?: string;
  detached: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
  inProgressOp?: string;
  staged: StatusFileEntry[];
  unstaged: StatusFileEntry[];
  untracked: StatusFileEntry[];
  conflicted: StatusFileEntry[];
  totalChanges: number;
}

export interface BranchEntry {
  name: string;
  fullRef: string;
  oid: string;
  isRemote: boolean;
  isCurrent: boolean;
  upstream?: string;
  track: string;
  subject: string;
  authorDate: string;
}

export interface TagEntry {
  name: string;
  oid: string;
  subject: string;
  date: string;
}

export interface BranchesResponse {
  repoRoot: string;
  currentBranch?: string;
  localBranches: BranchEntry[];
  remoteBranches: BranchEntry[];
  tags: TagEntry[];
}

export interface RefBadge {
  name: string;
  kind: 'head' | 'branch' | 'remote' | 'tag' | string;
}

export interface GraphEdge {
  fromLane: number;
  toLane: number;
  colorIdx: number;
  kind: 'top' | 'bottom' | 'pass' | string;
}

export interface CommitGraphItem {
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: string;
  subject: string;
  refs: RefBadge[];
  lane: number;
  colorIdx: number;
  edges: GraphEdge[];
  isMerge: boolean;
}

export interface CommitLogResponse {
  repoRoot: string;
  commits: CommitGraphItem[];
  maxLanes: number;
  hasMore: boolean;
}

export interface CommitChangedFile {
  path: string;
  oldPath?: string;
  kind: FileChangeKind;
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface CommitDetailResponse {
  repoRoot: string;
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerDate: string;
  subject: string;
  body: string;
  refs: RefBadge[];
  files: CommitChangedFile[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface WordSpan {
  text: string;
  changed: boolean;
}

export interface DiffLine {
  kind: 'context' | 'add' | 'del' | 'meta' | string;
  oldLine?: number;
  newLine?: number;
  text: string;
  spans?: WordSpan[];
}

export interface SideBySideCell {
  lineNo?: number;
  kind: 'context' | 'add' | 'del' | 'empty' | string;
  text: string;
  spans?: WordSpan[];
}

export interface SideBySideRow {
  left: SideBySideCell;
  right: SideBySideCell;
}

export interface DiffHunk {
  index: number;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
  rows: SideBySideRow[];
  rawPatch: string;
}

export interface FileDiff {
  path: string;
  oldPath?: string;
  kind: FileChangeKind;
  additions: number;
  deletions: number;
  binary: boolean;
  truncated: boolean;
  fileHeader?: string;
  hunks: DiffHunk[];
}

export interface DiffResponse {
  repoRoot: string;
  scope: string;
  files: FileDiff[];
  totalAdditions: number;
  totalDeletions: number;
  truncated: boolean;
}

export interface GitOpResult {
  ok: boolean;
  message: string;
  oid?: string;
  output: string;
}

export interface FileTreeNode {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  gitStatus?: string;
  children?: FileTreeNode[];
}

export interface ProjectTreeResponse {
  rootPath: string;
  isGitRepo: boolean;
  totalFiles: number;
  truncated: boolean;
  nodes: FileTreeNode[];
}

export interface DirEntryItem {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  ignored: boolean;
  gitStatus?: string;
  compactPath?: string;
  compactLabel?: string;
}

export interface DirectoryListingResponse {
  rootPath: string;
  relPath: string;
  isGitRepo: boolean;
  entries: DirEntryItem[];
}

export interface FileIndexResponse {
  rootPath: string;
  isGitRepo: boolean;
  files: string[];
  truncated: boolean;
}

export interface FileBlameResponse {
  rootPath: string;
  path: string;
  blame: BlameLine[];
  blameError?: string;
}

export interface BlameLine {
  line: number;
  oid: string;
  shortOid: string;
  author: string;
  authorTime: number;
  summary: string;
  isUncommitted: boolean;
}

export interface CodeFileResponse {
  rootPath: string;
  path: string;
  sizeBytes: number;
  lineCount: number;
  binary: boolean;
  truncated: boolean;
  readonly: boolean;
  content: string;
  language?: string;
  gitStatus?: string;
  blame: BlameLine[];
  blameError?: string;
}

export interface SaveCodeFileResponse {
  rootPath: string;
  path: string;
  bytesWritten: number;
  lineCount: number;
}

export interface SearchMatchItem {
  path: string;
  line: number;
  column: number;
  matchLen?: number;
  preview: string;
  beforeLines?: string[];
  afterLines?: string[];
}

export interface SearchCodeResponse {
  rootPath: string;
  query: string;
  matches: SearchMatchItem[];
  truncated: boolean;
  totalFilesMatched?: number;
  scannedFiles?: number;
  elapsedMs?: number;
}

export interface SearchCodeOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  isRegex?: boolean;
  includeGlob?: string;
  excludeGlob?: string;
  dir?: string;
  contextLines?: number;
  limit?: number;
  signal?: AbortSignal;
}

export interface FuzzyFileItem {
  path: string;
  score: number;
  matchIndices?: number[];
}

export interface FuzzyFileSearchResponse {
  rootPath: string;
  query: string;
  parsedLine?: number;
  files: FuzzyFileItem[];
  totalIndexed: number;
  truncated: boolean;
  elapsedMs: number;
}

export interface WorkspaceSymbolItem {
  name: string;
  kind: string;
  path: string;
  line: number;
  signature: string;
  score: number;
  matchIndices?: number[];
}

export interface WorkspaceSymbolSearchResponse {
  rootPath: string;
  query: string;
  symbols: WorkspaceSymbolItem[];
  totalSymbols: number;
  truncated: boolean;
  elapsedMs: number;
}

export interface StashEntry {
  index: number;
  selector: string;
  oid: string;
  message: string;
  date: string;
}

export interface StashListResponse {
  repoRoot: string;
  stashes: StashEntry[];
}

export type PrProvider = 'github' | 'gitlab' | 'gitee';
export type PrStateKind = 'open' | 'draft' | 'merged' | 'closed';
export type PrCheckState =
  | 'passed'
  | 'failed'
  | 'running'
  | 'queued'
  | 'cancelled'
  | 'timedOut'
  | 'skipped';
export type PrApprovalState = 'approved' | 'changesRequested' | 'reviewRequired';

export interface PrRemoteInfo {
  name: string;
  provider: PrProvider;
  host: string;
  owner: string;
  repo: string;
  webUrl: string;
}

export interface PrContextResponse {
  repoRoot: string;
  currentBranch?: string;
  defaultBase?: string;
  aheadOfBase: number;
  behindBase: number;
  remotes: PrRemoteInfo[];
  primaryRemote?: PrRemoteInfo;
  compareUrl?: string;
  authenticated: boolean;
  authProvider?: string;
  authHint?: string;
}

export interface PrCheckItem {
  id: string;
  name: string;
  state: PrCheckState;
  url?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface PrChecksSummary {
  total: number;
  passed: number;
  failed: number;
  pending: number;
  skipped: number;
}

export interface PrReviewerVerdict {
  login: string;
  verdict: 'approved' | 'changesRequested' | 'commented' | string;
  submittedAt?: string;
}

export interface PrCommentItem {
  id: string;
  author: string;
  body: string;
  path?: string;
  line?: number;
  createdAt: string;
  isReviewComment: boolean;
  resolved: boolean;
}

export interface PrChangedFile {
  path: string;
  oldPath?: string;
  kind: FileChangeKind;
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface PrSummaryItem {
  number: number;
  title: string;
  state: PrStateKind;
  author: string;
  headBranch: string;
  baseBranch: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  draft: boolean;
  mergeable?: boolean | null;
  conflicts: boolean;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
  commentsCount: number;
  checks?: PrChecksSummary;
  isCurrentBranch: boolean;
}

export interface PrListResponse {
  repoRoot: string;
  remote?: PrRemoteInfo;
  authenticated: boolean;
  authHint?: string;
  currentBranch?: string;
  currentBranchPr?: PrSummaryItem;
  prs: PrSummaryItem[];
}

export interface PrDetailResponse {
  pr: PrSummaryItem;
  body: string;
  checks: PrCheckItem[];
  checksSummary: PrChecksSummary;
  approvalState?: PrApprovalState;
  reviewers: PrReviewerVerdict[];
  comments: PrCommentItem[];
  unresolvedComments: number;
  files: PrChangedFile[];
}

export interface ResolvePrUrlResponse {
  ok: boolean;
  provider: PrProvider;
  host: string;
  owner: string;
  repo: string;
  number: number;
  url: string;
  summary?: PrSummaryItem;
  error?: string;
}

const GIT_STATUS_CACHE_TTL_MS = 3_000;
const gitStatusCache = new Map<string, { data: GitStatusResponse; ts: number }>();
const gitStatusInflight = new Map<string, Promise<GitStatusResponse>>();

export function invalidateGitStatusCache(root?: string): void {
  if (!root) {
    gitStatusCache.clear();
    gitStatusInflight.clear();
    return;
  }
  const key = root.trim();
  gitStatusCache.delete(key);
  gitStatusInflight.delete(key);
}

export function fetchGitStatus(
  root: string,
  signalOrOpts?: AbortSignal | { signal?: AbortSignal; force?: boolean },
): Promise<GitStatusResponse> {
  const key = root.trim();
  const signal = signalOrOpts instanceof AbortSignal ? signalOrOpts : signalOrOpts?.signal;
  const force = signalOrOpts instanceof AbortSignal ? false : Boolean(signalOrOpts?.force);

  if (!force && !signal) {
    const cached = gitStatusCache.get(key);
    if (cached && Date.now() - cached.ts < GIT_STATUS_CACHE_TTL_MS) {
      return Promise.resolve(cached.data);
    }
    const inflight = gitStatusInflight.get(key);
    if (inflight) return inflight;
  }

  const p = reqJson<GitStatusResponse>(`/v1/git-studio/status?root=${encodeURIComponent(root)}`, {
    signal,
  })
    .then((data) => {
      gitStatusCache.set(key, { data, ts: Date.now() });
      return data;
    })
    .finally(() => {
      if (gitStatusInflight.get(key) === p) {
        gitStatusInflight.delete(key);
      }
    });

  if (!signal) {
    gitStatusInflight.set(key, p);
  }
  return p;
}

export function prefetchGitStatus(root: string): void {
  const key = root.trim();
  if (!key || key === '.') return;
  void fetchGitStatus(key).catch(() => {
    // best-effort warm-up
  });
}

export function fetchGitBranches(
  root: string,
  optionsOrSignal?: AbortSignal | { localOnly?: boolean; limit?: number; signal?: AbortSignal },
): Promise<BranchesResponse> {
  const qs = new URLSearchParams({ root });
  let signal: AbortSignal | undefined;
  if (optionsOrSignal instanceof AbortSignal) {
    signal = optionsOrSignal;
  } else if (optionsOrSignal) {
    if (optionsOrSignal.localOnly) qs.set('localOnly', 'true');
    if (optionsOrSignal.limit && optionsOrSignal.limit > 0) {
      qs.set('limit', String(optionsOrSignal.limit));
    }
    signal = optionsOrSignal.signal;
  }
  return reqJson(`/v1/git-studio/branches?${qs.toString()}`, { signal });
}

export function fetchGitLog(
  params: {
    root: string;
    branch?: string;
    allRefs?: boolean;
    author?: string;
    query?: string;
    path?: string;
    limit?: number;
    skip?: number;
  },
  signal?: AbortSignal,
): Promise<CommitLogResponse> {
  return reqJson('/v1/git-studio/log', {
    method: 'POST',
    body: JSON.stringify(params),
    signal,
  });
}

export function fetchCommitDetail(
  root: string,
  oid: string,
  signal?: AbortSignal,
): Promise<CommitDetailResponse> {
  return reqJson(
    `/v1/git-studio/commit-detail?root=${encodeURIComponent(root)}&oid=${encodeURIComponent(oid)}`,
    { signal },
  );
}

export function fetchGitDiff(
  params: {
    root: string;
    scope: 'unstaged' | 'staged' | 'untracked' | 'commit' | 'branch';
    path?: string;
    oid?: string;
    base?: string;
    head?: string;
    contextLines?: number;
  },
  signal?: AbortSignal,
): Promise<DiffResponse> {
  return reqJson('/v1/git-studio/diff', {
    method: 'POST',
    body: JSON.stringify(params),
    signal,
  });
}

export function stageGitFiles(root: string, paths: string[], all = false): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/stage', {
    method: 'POST',
    body: JSON.stringify({ root, paths, all }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function unstageGitFiles(root: string, paths: string[], all = false): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/unstage', {
    method: 'POST',
    body: JSON.stringify({ root, paths, all }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function applyGitHunk(params: {
  root: string;
  path: string;
  action: 'stage' | 'unstage' | 'discard';
  fileHeader: string;
  rawPatch: string;
}): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/hunk', {
    method: 'POST',
    body: JSON.stringify(params),
  }).then((res) => {
    invalidateGitStatusCache(params.root);
    return res;
  });
}

export function discardGitFiles(
  root: string,
  paths: string[],
  untracked = false,
): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/discard', {
    method: 'POST',
    body: JSON.stringify({ root, paths, untracked }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function commitGitChanges(params: {
  root: string;
  message: string;
  amend?: boolean;
  stageAll?: boolean;
}): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/commit', {
    method: 'POST',
    body: JSON.stringify(params),
  }).then((res) => {
    invalidateGitStatusCache(params.root);
    return res;
  });
}

export function pushGitChanges(root: string, remote?: string, branch?: string): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/push', {
    method: 'POST',
    body: JSON.stringify({ root, remote, branch }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function pullGitChanges(root: string, rebase = false): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/pull', {
    method: 'POST',
    body: JSON.stringify({ root, rebase }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function fetchGitRemote(root: string, remote?: string): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/fetch', {
    method: 'POST',
    body: JSON.stringify({ root, remote }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function fetchGitStashes(root: string, signal?: AbortSignal): Promise<StashListResponse> {
  return reqJson(`/v1/git-studio/stashes?root=${encodeURIComponent(root)}`, { signal });
}

export function pushGitStash(
  root: string,
  message?: string,
  includeUntracked = true,
): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/stash/push', {
    method: 'POST',
    body: JSON.stringify({ root, message, includeUntracked }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function applyGitStash(root: string, index: number, pop = false): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/stash/apply', {
    method: 'POST',
    body: JSON.stringify({ root, index, pop }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function dropGitStash(root: string, index: number): Promise<GitOpResult> {
  return reqJson<GitOpResult>('/v1/git-studio/stash/drop', {
    method: 'POST',
    body: JSON.stringify({ root, index }),
  }).then((res) => {
    invalidateGitStatusCache(root);
    return res;
  });
}

export function fetchPrContext(root: string, signal?: AbortSignal): Promise<PrContextResponse> {
  return reqJson(`/v1/git-studio/pr/context?root=${encodeURIComponent(root)}`, { signal });
}

export function fetchPrList(
  params: { root: string; state?: 'open' | 'closed' | 'all'; remote?: string; refresh?: boolean },
  signal?: AbortSignal,
): Promise<PrListResponse> {
  const qs = new URLSearchParams({ root: params.root });
  if (params.state) qs.set('state', params.state);
  if (params.remote) qs.set('remote', params.remote);
  if (params.refresh) qs.set('refresh', 'true');
  return reqJson(`/v1/git-studio/pr/list?${qs.toString()}`, { signal });
}

export function fetchPrDetail(
  params: { root: string; number?: number; remote?: string; url?: string },
  signal?: AbortSignal,
): Promise<PrDetailResponse> {
  const qs = new URLSearchParams({ root: params.root || '.' });
  if (params.number) qs.set('number', String(params.number));
  if (params.remote) qs.set('remote', params.remote);
  if (params.url) qs.set('url', params.url);
  return reqJson(`/v1/git-studio/pr/detail?${qs.toString()}`, { signal });
}

export function resolvePrByUrl(url: string, signal?: AbortSignal): Promise<ResolvePrUrlResponse> {
  return reqJson(`/v1/git-studio/pr/resolve-url?url=${encodeURIComponent(url)}`, { signal });
}

export function createPullRequest(params: {
  root: string;
  title: string;
  body?: string;
  head?: string;
  base?: string;
  draft?: boolean;
  remote?: string;
  pushFirst?: boolean;
}): Promise<PrSummaryItem> {
  return reqJson('/v1/git-studio/pr/create', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function mergePullRequest(params: {
  root: string;
  number: number;
  method?: 'merge' | 'squash' | 'rebase';
  remote?: string;
}): Promise<GitOpResult> {
  return reqJson('/v1/git-studio/pr/merge', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function commentPullRequest(params: {
  root: string;
  number: number;
  body: string;
  remote?: string;
}): Promise<GitOpResult> {
  return reqJson('/v1/git-studio/pr/comment', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function checkoutPrBranch(params: {
  root: string;
  number: number;
  remote?: string;
}): Promise<GitOpResult> {
  return reqJson('/v1/git-studio/pr/checkout', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export interface ParsedPrUrl {
  provider: PrProvider;
  host: string;
  owner: string;
  repo: string;
  number: number;
  url: string;
}

export function parsePrUrlClient(href: string): ParsedPrUrl | null {
  const trimmed = (href ?? '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const segs = parsed.pathname.split('/').filter(Boolean);
  if (segs.length < 4) return null;
  const safeSeg = (s: string) => s !== '.' && s !== '..' && /^[A-Za-z0-9_.-]+$/.test(s);

  const dashIdx = segs.indexOf('-');
  if (dashIdx >= 2 && segs[dashIdx + 1] === 'merge_requests' && segs[dashIdx + 2]) {
    const num = Number(segs[dashIdx + 2]);
    const repoSegs = segs.slice(0, dashIdx);
    if (!Number.isSafeInteger(num) || num <= 0 || repoSegs.some((s) => !safeSeg(s))) return null;
    return {
      provider: 'gitlab',
      host,
      owner: repoSegs.slice(0, -1).join('/'),
      repo: repoSegs[repoSegs.length - 1],
      number: num,
      url: trimmed,
    };
  }

  if (segs[2] === 'pull' && safeSeg(segs[0]) && safeSeg(segs[1])) {
    const num = Number(segs[3]);
    if (!Number.isSafeInteger(num) || num <= 0) return null;
    return {
      provider: 'github',
      host,
      owner: segs[0],
      repo: segs[1],
      number: num,
      url: trimmed,
    };
  }

  if (segs[2] === 'pulls' && safeSeg(segs[0]) && safeSeg(segs[1])) {
    const num = Number(segs[3]);
    if (!Number.isSafeInteger(num) || num <= 0) return null;
    return {
      provider: 'gitee',
      host,
      owner: segs[0],
      repo: segs[1],
      number: num,
      url: trimmed,
    };
  }

  return null;
}

export function inferCodeBlockFilePath(lang: string, rawText: string): string | null {
  const cleanLang = (lang ?? '').trim();
  // Info string formats: `tsx:src/App.tsx`, `ts title="src/a.ts"`, `rust file=src/main.rs`
  const colonMatch = cleanLang.match(/^[A-Za-z0-9_+-]+:([^\s"'`]+\.[A-Za-z0-9]{1,10})$/);
  if (colonMatch) return colonMatch[1].replace(/^\.\//, '');
  const attrMatch = cleanLang.match(/(?:title|file|path)=["']?([^"'\s]+\.[A-Za-z0-9]{1,10})["']?/i);
  if (attrMatch) return attrMatch[1].replace(/^\.\//, '');

  // Leading comment hint inside the first 2 lines: `// apps/web/src/App.tsx`, `# rust/src/lib.rs`, `/* a.css */`
  const lines = (rawText ?? '').replace(/\r\n/g, '\n').split('\n').slice(0, 2);
  for (const line of lines) {
    const trimmed = line.trim();
    const commentMatch = trimmed.match(
      /^(?:\/\/|#|\/\*|<!--|--)\s*(?:file:\s*)?([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.[A-Za-z0-9]{1,10})(?:\s*\*\/|\s*-->)?\s*$/i,
    );
    if (commentMatch) {
      const candidate = commentMatch[1].replace(/^\.\//, '');
      if (!candidate.includes('..') && !/^https?:/i.test(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export function checkoutGitBranch(root: string, target: string, create = false): Promise<GitOpResult> {
  return reqJson('/v1/git-studio/checkout', {
    method: 'POST',
    body: JSON.stringify({ root, target, create }),
  });
}

export function cherryPickGitCommit(root: string, oid: string): Promise<GitOpResult> {
  return reqJson('/v1/git-studio/cherry-pick', {
    method: 'POST',
    body: JSON.stringify({ root, oid }),
  });
}

export function revertGitCommit(root: string, oid: string): Promise<GitOpResult> {
  return reqJson('/v1/git-studio/revert', {
    method: 'POST',
    body: JSON.stringify({ root, oid }),
  });
}

export function fetchProjectTree(root: string, signal?: AbortSignal): Promise<ProjectTreeResponse> {
  return reqJson(`/v1/git-studio/tree?root=${encodeURIComponent(root)}`, { signal });
}

export function fetchProjectDir(
  root: string,
  rel = '',
  signal?: AbortSignal,
): Promise<DirectoryListingResponse> {
  return reqJson(
    `/v1/git-studio/dir?root=${encodeURIComponent(root)}&rel=${encodeURIComponent(rel)}`,
    { signal },
  );
}

export function fetchProjectFileIndex(
  root: string,
  optionsOrSignal?: AbortSignal | { q?: string; limit?: number; signal?: AbortSignal },
): Promise<FileIndexResponse> {
  const qs = new URLSearchParams({ root });
  let signal: AbortSignal | undefined;
  if (optionsOrSignal instanceof AbortSignal) {
    signal = optionsOrSignal;
  } else if (optionsOrSignal) {
    if (optionsOrSignal.q && optionsOrSignal.q.trim()) qs.set('q', optionsOrSignal.q.trim());
    if (optionsOrSignal.limit && optionsOrSignal.limit > 0) {
      qs.set('limit', String(optionsOrSignal.limit));
    }
    signal = optionsOrSignal.signal;
  }
  return reqJson(`/v1/git-studio/files-index?${qs.toString()}`, { signal });
}

export function fetchCodeFile(
  root: string,
  path: string,
  blame = false,
  signal?: AbortSignal,
): Promise<CodeFileResponse> {
  return reqJson(
    `/v1/git-studio/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}&blame=${blame ? 'true' : 'false'}`,
    { signal },
  );
}

export function fetchCodeBlame(
  root: string,
  path: string,
  signal?: AbortSignal,
): Promise<FileBlameResponse> {
  return reqJson(
    `/v1/git-studio/blame?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`,
    { signal },
  );
}

export function saveCodeFile(
  root: string,
  path: string,
  content: string,
): Promise<SaveCodeFileResponse> {
  return reqJson('/v1/git-studio/file/save', {
    method: 'POST',
    body: JSON.stringify({ root, path, content }),
  });
}

export function searchProjectCode(
  root: string,
  query: string,
  caseSensitiveOrOpts: boolean | SearchCodeOptions = false,
  limit = 150,
  signal?: AbortSignal,
): Promise<SearchCodeResponse> {
  const qs = new URLSearchParams({ root, query });
  let reqSignal = signal;
  if (typeof caseSensitiveOrOpts === 'object' && caseSensitiveOrOpts !== null) {
    qs.set('caseSensitive', caseSensitiveOrOpts.caseSensitive ? 'true' : 'false');
    if (caseSensitiveOrOpts.wholeWord) qs.set('wholeWord', 'true');
    if (caseSensitiveOrOpts.isRegex) qs.set('isRegex', 'true');
    if (caseSensitiveOrOpts.includeGlob?.trim()) {
      qs.set('includeGlob', caseSensitiveOrOpts.includeGlob.trim());
    }
    if (caseSensitiveOrOpts.excludeGlob?.trim()) {
      qs.set('excludeGlob', caseSensitiveOrOpts.excludeGlob.trim());
    }
    if (caseSensitiveOrOpts.dir?.trim()) {
      qs.set('dir', caseSensitiveOrOpts.dir.trim());
    }
    if (caseSensitiveOrOpts.contextLines && caseSensitiveOrOpts.contextLines > 0) {
      qs.set('contextLines', String(caseSensitiveOrOpts.contextLines));
    }
    qs.set('limit', String(caseSensitiveOrOpts.limit ?? limit));
    reqSignal = caseSensitiveOrOpts.signal ?? signal;
  } else {
    qs.set('caseSensitive', caseSensitiveOrOpts ? 'true' : 'false');
    qs.set('limit', String(limit));
  }
  return reqJson(`/v1/git-studio/search?${qs.toString()}`, { signal: reqSignal });
}

export function searchProjectFilesFuzzy(
  root: string,
  q: string,
  opts?: {
    includeGlob?: string;
    excludeGlob?: string;
    dir?: string;
    limit?: number;
    signal?: AbortSignal;
  },
): Promise<FuzzyFileSearchResponse> {
  const qs = new URLSearchParams({ root, q });
  if (opts?.includeGlob?.trim()) qs.set('includeGlob', opts.includeGlob.trim());
  if (opts?.excludeGlob?.trim()) qs.set('excludeGlob', opts.excludeGlob.trim());
  if (opts?.dir?.trim()) qs.set('dir', opts.dir.trim());
  if (opts?.limit) qs.set('limit', String(opts.limit));
  return reqJson(`/v1/git-studio/search-files?${qs.toString()}`, { signal: opts?.signal });
}

export function searchProjectSymbols(
  root: string,
  q: string,
  opts?: {
    dir?: string;
    limit?: number;
    signal?: AbortSignal;
  },
): Promise<WorkspaceSymbolSearchResponse> {
  const qs = new URLSearchParams({ root, q });
  if (opts?.dir?.trim()) qs.set('dir', opts.dir.trim());
  if (opts?.limit) qs.set('limit', String(opts.limit));
  return reqJson(`/v1/git-studio/search-symbols?${qs.toString()}`, { signal: opts?.signal });
}

export function statusBadgeColor(code: string): string {
  switch (code) {
    case 'A':
    case '?':
      return '#10b981'; // emerald
    case 'D':
      return '#ef4444'; // red
    case 'R':
    case 'C':
      return '#0ea5e9'; // sky
    case 'U':
      return '#f97316'; // orange
    case 'M':
    default:
      return '#f59e0b'; // amber
  }
}

export function changeKindShort(kind: FileChangeKind): string {
  switch (kind) {
    case 'added':
      return 'A';
    case 'deleted':
      return 'D';
    case 'renamed':
      return 'R';
    case 'copied':
      return 'C';
    case 'untracked':
      return '?';
    case 'conflicted':
      return 'U';
    case 'typeChanged':
      return 'T';
    case 'modified':
    default:
      return 'M';
  }
}

export function formatRelativeDate(isoOrUnix: string | number, isZh = true): string {
  const ts = typeof isoOrUnix === 'number' ? isoOrUnix * 1000 : Date.parse(isoOrUnix);
  if (!Number.isFinite(ts) || ts <= 0) return String(isoOrUnix || '');
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return isZh ? '刚刚' : 'just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return isZh ? `${min} 分钟前` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return isZh ? `${hr} 小时前` : `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return isZh ? `${day} 天前` : `${day}d ago`;
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}

export function suggestCommitMessage(status: GitStatusResponse | null): string {
  if (!status) return '';
  const source =
    status.staged.length > 0
      ? status.staged
      : [...status.unstaged, ...status.untracked];
  if (source.length === 0) return '';

  const allAdded = source.every((f) => f.kind === 'added' || f.kind === 'untracked');
  const allDeleted = source.every((f) => f.kind === 'deleted');
  const allDocs = source.every((f) => /\.(md|mdx|txt|rst)$/i.test(f.path) || f.path.startsWith('docs/'));
  const allTests = source.every((f) => /(?:^|\/)(?:tests?|__tests__)\/|\.test\.|\.spec\.|_test\.rs$/i.test(f.path));
  const allStyle = source.every((f) => /\.(css|scss|less|styl)$/i.test(f.path));
  const allChore = source.every((f) =>
    /(?:package\.json|Cargo\.toml|Cargo\.lock|tsconfig|\.gitignore|\.yml|\.yaml)$/i.test(f.path),
  );

  let type = 'chore';
  if (allDocs) type = 'docs';
  else if (allTests) type = 'test';
  else if (allStyle) type = 'style';
  else if (allAdded) type = 'feat';
  else if (allDeleted) type = 'chore';
  else if (allChore) type = 'chore';
  else type = 'feat';

  const topSegments = Array.from(
    new Set(
      source
        .map((f) => {
          const parts = f.path.split('/').filter(Boolean);
          if (parts.length <= 1) return '';
          if ((parts[0] === 'apps' || parts[0] === 'crates' || parts[0] === 'packages') && parts[1]) {
            return parts[1];
          }
          if (parts[0] === 'rust' && parts[1] === 'crates' && parts[2]) {
            return parts[2];
          }
          return parts[0];
        })
        .filter(Boolean),
    ),
  );
  const scope = topSegments.length === 1 ? `(${topSegments[0]})` : '';

  const baseName = (p: string) => p.split('/').pop() || p;
  if (source.length === 1) {
    const f = source[0];
    const name = baseName(f.path);
    const verb =
      f.kind === 'added' || f.kind === 'untracked'
        ? 'add'
        : f.kind === 'deleted'
          ? 'remove'
          : f.kind === 'renamed'
            ? 'rename'
            : 'update';
    return `${type}${scope}: ${verb} ${name}`;
  }

  const names = source.slice(0, 2).map((f) => baseName(f.path)).join(', ');
  const suffix = source.length > 2 ? ` (+${source.length - 2} files)` : '';
  const verb = allAdded ? 'add' : allDeleted ? 'remove' : 'update';
  return `${type}${scope}: ${verb} ${names}${suffix}`;
}
