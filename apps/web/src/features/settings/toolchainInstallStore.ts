import {
  fetchToolchainsStatus,
  installToolchain,
  type ToolchainsReportDto,
} from '../projects/projectsApi';

export interface ToolchainInstallTask {
  id: string;
  name: string;
  startedAt: number;
}

export interface ToolchainInstallNotice {
  id: string;
  kind: 'ok' | 'err';
  text: string;
  at: number;
}

export interface ToolchainInstallSnapshot {
  installing: Record<string, ToolchainInstallTask>;
  notice: ToolchainInstallNotice | null;
  report: ToolchainsReportDto | null;
}

let installingMap: Record<string, ToolchainInstallTask> = {};
let latestNotice: ToolchainInstallNotice | null = null;
let cachedReport: ToolchainsReportDto | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getToolchainInstallSnapshot(): ToolchainInstallSnapshot {
  return {
    installing: { ...installingMap },
    notice: latestNotice,
    report: cachedReport,
  };
}

export function subscribeToolchainInstallStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setCachedToolchainsReport(report: ToolchainsReportDto): void {
  cachedReport = report;
  emit();
}

export function clearToolchainInstallNotice(): void {
  if (!latestNotice) return;
  latestNotice = null;
  emit();
}

export function resetToolchainInstallStore(): void {
  installingMap = {};
  latestNotice = null;
  cachedReport = null;
  emit();
}

export async function startToolchainInstall(params: {
  id: string;
  name: string;
  okText: string;
  failedText: string;
  installFn?: typeof installToolchain;
  fetchFn?: typeof fetchToolchainsStatus;
}): Promise<boolean> {
  const {
    id,
    name,
    okText,
    failedText,
    installFn = installToolchain,
    fetchFn = fetchToolchainsStatus,
  } = params;
  if (installingMap[id]) return false;

  installingMap = {
    ...installingMap,
    [id]: { id, name, startedAt: Date.now() },
  };
  latestNotice = null;
  emit();

  try {
    const res = await installFn(id);
    if (res.ok) {
      latestNotice = { id, kind: 'ok', text: okText, at: Date.now() };
    } else {
      latestNotice = {
        id,
        kind: 'err',
        text: res.error || failedText,
        at: Date.now(),
      };
    }
    try {
      cachedReport = await fetchFn();
    } catch {
      // keep previous cached report on refresh hiccup
    }
    return Boolean(res.ok);
  } catch (err) {
    latestNotice = {
      id,
      kind: 'err',
      text: err instanceof Error ? err.message : String(err),
      at: Date.now(),
    };
    return false;
  } finally {
    const next = { ...installingMap };
    delete next[id];
    installingMap = next;
    emit();
  }
}
