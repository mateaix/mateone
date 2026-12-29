export type AuthMethod = 'password' | 'private-key' | 'agent' | 'keyboard-interactive';
export type PortForwardKind = 'local' | 'remote';
export type HostConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export type RiskLevel = 'safe' | 'medium' | 'high' | 'critical';
export type ReviewStatus = 'pending_review' | 'approved' | 'modified' | 'rejected' | 'executed';
export type LineEnding = 'lf' | 'crlf' | 'mixed';

export interface PortForwardSpec {
  id: string;
  kind: PortForwardKind;
  bindHost: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  autoStart: boolean;
}

export interface SshHostAsset {
  id: string;
  name: string;
  group: string;
  tags: string[];
  hostname: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  identityFile?: string | null;
  hasPasswordSecret: boolean;
  hasPrivateKeySecret: boolean;
  hasPassphraseSecret: boolean;
  jumpHostId?: string | null;
  portForwards: PortForwardSpec[];
  keepaliveSecs: number;
  connectTimeoutSecs: number;
  strictHostKey: boolean;
  envVars: Record<string, string>;
  autoConnect?: boolean;
  source?: string;
  notes: string;
  status: HostConnectionStatus;
  lastError?: string | null;
  lastConnectedMs?: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UpsertHostRequest {
  id?: string;
  name: string;
  group?: string;
  tags?: string[];
  hostname: string;
  port?: number;
  username?: string;
  authMethod?: AuthMethod;
  identityFile?: string;
  passwordSecret?: string;
  privateKeySecret?: string;
  passphraseSecret?: string;
  clearSecrets?: boolean;
  jumpHostId?: string;
  portForwards?: PortForwardSpec[];
  keepaliveSecs?: number;
  connectTimeoutSecs?: number;
  strictHostKey?: boolean;
  autoConnect?: boolean;
  source?: string;
  notes?: string;
}

export interface SshConfigSyncResult {
  hosts: SshHostAsset[];
  warningCount: number;
  warnings: string[];
  configPath: string;
}

export interface SshTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface LocalSshKeyInfo {
  name: string;
  privateKeyPath: string;
  pubkeyPath?: string | null;
  algorithm: string;
  fingerprintSha256: string;
  encrypted: boolean;
  inAgent: boolean;
  pubkeyContent?: string | null;
}

export interface LocalSshKeysSnapshot {
  sshDir: string;
  agentAvailable: boolean;
  agentKeyCount: number;
  keys: LocalSshKeyInfo[];
}

export interface PtyStreamBatch {
  sessionId: string;
  seq: number;
  stream: string;
  dataBase64: string;
  timestampMs: number;
  droppedChunks?: number;
}

export interface PtySessionMeta {
  sessionId: string;
  hostId: string;
  cols: number;
  rows: number;
  termType: string;
  createdAtMs: number;
}

export interface RemoteFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  permissions: string;
  modifiedMs?: number | null;
}

export interface RemoteFileContent {
  path: string;
  content: string;
  lineEnding: LineEnding;
  sizeBytes: number;
  hadBom: boolean;
  truncated?: boolean;
  isBinary?: boolean;
}

export interface LocalFsEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtime?: number | null;
}

export interface LocalFsShortcut {
  label: string;
  path: string;
}

export interface LocalFsListing {
  cwd: string;
  parent?: string | null;
  home: string;
  shortcuts: LocalFsShortcut[];
  entries: LocalFsEntry[];
}

export interface SftpTransferProgress {
  transferId: string;
  direction: 'upload' | 'download' | string;
  fileName: string;
  remotePath: string;
  bytesTransferred: number;
  totalBytes: number;
  done: boolean;
}

export interface SftpTransferResult {
  localPath: string;
  remotePath: string;
  fileName: string;
  bytes: number;
  sha256: string;
}

export interface ScriptExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  durationMs: number;
  scriptPath: string;
}

export interface AdversarialCritique {
  id: string;
  severity: RiskLevel;
  category: string;
  lineNumber: number;
  title: string;
  failureMode: string;
  mitigation: string;
}

export interface DryRunImpact {
  affectedPaths: string[];
  affectedServices: string[];
  reversible: boolean;
  summary: string;
  saferAlternative?: string | null;
}

export interface ReviewProposal {
  id: string;
  hostIds: string[];
  actor: string;
  title: string;
  originalCommand: string;
  proposedCommand: string;
  approvedCommandHash?: string | null;
  riskLevel: RiskLevel;
  requiresHumanApproval: boolean;
  blockedByPolicy: boolean;
  status: ReviewStatus;
  critiques: AdversarialCritique[];
  dryRunImpact: DryRunImpact;
  unifiedDiff: string;
  operatorNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type ReviewDecision =
  | { action: 'approve'; note: string }
  | { action: 'modify'; revisedCommand: string; note: string }
  | { action: 'reject'; note: string };

export interface CommandAuditEntry {
  id: string;
  sessionId: string;
  hostId: string;
  hostName: string;
  actor: string;
  command: string;
  riskLevel: string;
  reviewId?: string | null;
  reviewDecision?: string | null;
  exitCode?: number | null;
  durationMs: number;
  stdoutPreview: string;
  startedAtMs: number;
  finishedAtMs?: number | null;
}

export interface SessionRecordingMeta {
  id: string;
  sessionId: string;
  hostId: string;
  hostName: string;
  cols: number;
  rows: number;
  startedAtMs: number;
  endedAtMs?: number | null;
  durationSecs: number;
  frameCount: number;
  bytesTotal: number;
}

export interface RecordingEvent {
  type: 'data' | 'resize' | 'snapshot';
  time: number;
  stream?: string;
  cols?: number;
  rows?: number;
  data?: string;
}

export interface RecordingPlayback {
  meta: SessionRecordingMeta;
  events: RecordingEvent[];
  index: Array<{ type: string; time: number; offset?: number; cols?: number; rows?: number }>;
}

export interface BatchHostResult {
  hostId: string;
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  durationMs: number;
  error?: string | null;
}

export interface HostMetrics {
  hostname: string;
  osPretty: string;
  uptimeSecs: number;
  loadAvg: [number, number, number];
  memTotalMb: number;
  memUsedMb: number;
  cpuCores: number;
  diskMounts: Array<{
    filesystem: string;
    mountPoint: string;
    size: string;
    used: string;
    avail: string;
    usePct: string;
  }>;
}

export interface HostKeyRecord {
  hostId: string;
  algorithm: string;
  fingerprintSha256: string;
  firstSeenMs: number;
  lastSeenMs: number;
}

export interface ContainerSummary {
  id: string;
  name: string;
  image: string;
  status: string;
  ports: string;
}

export interface DeploymentProbeResult {
  dockerAvailable: boolean;
  kubectlAvailable: boolean;
  containers: ContainerSummary[];
  rawK8sPods: string;
}

export interface ExecOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  totalBytes: number;
  durationMs: number;
}

export type ServiceAction = 'status' | 'start' | 'stop' | 'restart' | 'reload';

export interface PlatformShortcutHints {
  isMac: boolean;
  copy: string;
  paste: string;
  search: string;
  saveFile: string;
  splitPane: string;
  submitReview: string;
}

export function detectClientShortcuts(): PlatformShortcutHints {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = `${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`.toLowerCase();
  const isMac = ua.includes('mac');
  return isMac
    ? {
        isMac: true,
        copy: '⌘C',
        paste: '⌘V',
        search: '⌘F',
        saveFile: '⌘S',
        splitPane: '⌘D',
        submitReview: '⌘↵',
      }
    : {
        isMac: false,
        copy: 'Ctrl+Shift+C',
        paste: 'Ctrl+Shift+V',
        search: 'Ctrl+Shift+F',
        saveFile: 'Ctrl+S',
        splitPane: 'Ctrl+Shift+D',
        submitReview: 'Ctrl+↵',
      };
}
