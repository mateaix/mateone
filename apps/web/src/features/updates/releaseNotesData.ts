import type { DesktopAppUpdateInfo } from '../../lib/localRuntime';

export type ReleaseNoteCategory =
  | 'features'
  | 'improvements'
  | 'performance'
  | 'fixes'
  | 'security';

export interface ReleaseNoteRef {
  label: string;
  url: string;
}

export interface ReleaseNoteEntry {
  id: string;
  category: ReleaseNoteCategory;
  moduleZh: string;
  moduleEn: string;
  textZh: string;
  textEn: string;
  version: string;
  ref?: ReleaseNoteRef;
}

export interface ReleaseVersionBundle {
  version: string;
  date: string;
  entries: ReleaseNoteEntry[];
}

export interface AggregatedModuleGroup {
  id: string;
  label: string;
  entries: ReleaseNoteEntry[];
}

export interface AggregatedCategoryGroup {
  category: ReleaseNoteCategory;
  count: number;
  modules: AggregatedModuleGroup[];
}

export interface OpenWhatsNewDetail {
  updateInfo?: DesktopAppUpdateInfo | null;
  initialScope?: 'latest' | 'recent';
}

export const OPEN_WHATS_NEW_EVENT = 'mateone:open-whats-new';
export const UPDATE_STATUS_CHANGED_EVENT = 'mateone:desktop-update-status';
export const WHATS_NEW_DISMISSED_DAY_KEY = 'mateone.whatsNew.dismissedDay.v1';
export const WHATS_NEW_LAST_SEEN_VERSION_KEY = 'mateone.whatsNew.lastSeenVersion.v1';

export const CATEGORY_ORDER: ReleaseNoteCategory[] = [
  'features',
  'improvements',
  'performance',
  'fixes',
  'security',
];

export const CATEGORY_DOT_VAR: Record<ReleaseNoteCategory, string> = {
  features: 'var(--mo-tone-accent-icon)',
  improvements: 'var(--mo-tone-info-icon)',
  performance: 'var(--mo-tone-success-icon)',
  fixes: 'var(--mo-tone-warning-icon)',
  security: 'var(--mo-tone-violet-icon)',
};

const GITHUB_RELEASES = 'https://github.com/mateaix/mateone/releases/tag';

export const RELEASE_BUNDLES: ReleaseVersionBundle[] = [
  {
    version: '0.3.3',
    date: '2026-12-30',
    entries: [
      {
        id: '033-f-vault',
        category: 'features',
        moduleZh: '知识库',
        moduleEn: 'Knowledge Vault',
        textZh:
          '新增兼容 Obsidian 的本地 Knowledge Vault（`~/.mateone/vault/`）：双向 Markdown + `[[wikilink]]` 知识图谱，覆盖 SSH 主机、数据库、模块、Runbook 与事故五类实体，支持 BM25 + Semantic + PPR + ACT-R + MMR 混合检索及 3 个新 MCP 工具（`:8084/mcp` 总计 89 个）。',
        textEn:
          'Added Obsidian-compatible local Knowledge Vault (`~/.mateone/vault/`): bidirectional Markdown + `[[wikilink]]` graph for SSH hosts, databases, modules, runbooks, and incidents, with BM25 + Semantic + PPR + ACT-R + MMR hybrid retrieval and 3 new MCP tools (89 total on `:8084/mcp`).',
        version: '0.3.3',
      },
      {
        id: '033-f-vault-ui',
        category: 'features',
        moduleZh: '知识库',
        moduleEn: 'Knowledge Vault',
        textZh:
          '新增交互式关系图谱 `MemoryGraphCanvas` 与检索面板 `MemoryRetrievePanel`，接入 SSH / 数据库操作自动结晶；低风险字段自动原地演化，高风险冲突写入 `inbox/` 待人工确认。',
        textEn:
          'Added interactive `MemoryGraphCanvas` and `MemoryRetrievePanel`, automatic SSH/DB crystallization, in-place evolution for low-risk fields, and `inbox/` review queueing for high-risk contradictions.',
        version: '0.3.3',
      },
      {
        id: '033-f-code-search',
        category: 'features',
        moduleZh: '代码与 Git',
        moduleEn: 'Code & Git',
        textZh:
          '代码阅读器新增类 IDEA 全局模糊文件与符号搜索（`Shift+Shift` / `CodeGlobalSearchModal`）、文件树与编辑区右键菜单（复制相对/绝对路径及行号）与划词 AI 分析浮条。',
        textEn:
          'Added IDEA-grade global fuzzy file/symbol search (`Shift+Shift` / `CodeGlobalSearchModal`), tree and editor context menus (copy relative/absolute path & line), and inline code-selection AI popover.',
        version: '0.3.3',
      },
      {
        id: '033-f-api-json',
        category: 'features',
        moduleZh: 'API Studio',
        moduleEn: 'API Studio',
        textZh:
          '响应面板新增彩色 JSON 语法高亮、节点折叠/展开、内联搜索、请求 JSON 格式化以及选中文本交给 AI 解释分析。',
        textEn:
          'Added colored JSON syntax highlighting, node folding, inline search, request JSON formatting, and response-selection AI analysis.',
        version: '0.3.3',
      },
      {
        id: '033-f-shell',
        category: 'features',
        moduleZh: '界面与主题',
        moduleEn: 'UI & Themes',
        textZh:
          '抽出可复用 `UiWorkbenchShell` 组件，统一对齐代码与 Git、数据库、SSH 运维、API Studio 与 Artifacts 全宽顶栏；新增五套主题一致的 `WhatsNewModal` 双栏分类更新弹窗。',
        textEn:
          'Extracted reusable `UiWorkbenchShell` aligning full-bleed top chrome across Code & Git, Database, SSH Ops, API Studio, and Artifacts; added this two-pane `WhatsNewModal` release viewer.',
        version: '0.3.3',
      },
      {
        id: '033-i-ssh-flow',
        category: 'improvements',
        moduleZh: 'SSH 运维',
        moduleEn: 'SSH Ops',
        textZh:
          '改为「先选主机、再展开子菜单」两层渐进披露；SFTP 支持 100% 全宽双栏浏览，底部共享终端可折叠与拖拽调高（Ctrl+` 不卸载 PTY）。',
        textEn:
          'Reorganized `/ssh` with host-centric progressive disclosure; SFTP now expands to 100% dual-pane width with a collapsible/resizable shared bottom terminal (Ctrl+` keeps PTY alive).',
        version: '0.3.3',
      },
      {
        id: '033-i-ssh-monitor',
        category: 'improvements',
        moduleZh: 'SSH 运维',
        moduleEn: 'SSH Ops',
        textZh:
          '主机监控完成 7 项升级：顶部主机栏去重、过滤虚拟挂载点、Docker 容器支持「看日志 / AI 排查」、按系统智能预设日志路径、服务新增 `Start` 与常用快捷芯片、负载健康色阶与一键连接引导。',
        textEn:
          'Completed 7 Host Monitor upgrades: deduplicated host bar, virtual mount filter, interactive Docker container logs / AI diagnose, OS-smart log presets, service `Start` + quick chips, load health tones, and 1-click connect CTA.',
        version: '0.3.3',
      },
      {
        id: '033-i-db',
        category: 'improvements',
        moduleZh: '数据库',
        moduleEn: 'Database',
        textZh:
          '完善多引擎纯 Rust 驱动与 SQL 高亮编辑器；点击「数 / 构」自动动态回填 SQL 并打通对话内 AI 问数与底层巡检。',
        textEn:
          'Enriched pure-Rust DB drivers and syntax-highlighted SQL editor; clicking Data/Schema populates SQL dynamically and connects directly to AI ask-data and inspection.',
        version: '0.3.3',
      },
      {
        id: '033-i-theme',
        category: 'improvements',
        moduleZh: '界面与主题',
        moduleEn: 'UI & Themes',
        textZh:
          '落地 **Quiet Mineral & Ink** 五套主题统一语义令牌（`--mo-tone-*`、`--mo-chip-*`）：Artifact 胶囊升级为白卡 + 钴蓝图标槽，清除浅色模式低对比度 `#38bdf8` 与裸写 `*-400`，并同步五语 Diátaxis 文档站（236 页）。',
        textEn:
          'Unified **Quiet Mineral & Ink** tokens (`--mo-tone-*`, `--mo-chip-*`) across all 5 themes: upgraded Artifact pills to crisp card + cobalt icon well, removed low-contrast `#38bdf8` and unguarded `*-400`, and synced the 5-language Diátaxis docs site (236 pages).',
        version: '0.3.3',
      },
      {
        id: '033-p-cu',
        category: 'performance',
        moduleZh: 'Computer Use',
        moduleEn: 'Computer Use',
        textZh:
          'macOS 窗口与辅助功能检查迁移至原生 CoreGraphics / ApplicationServices FFI：`computer_list_windows` 从 `20,000 ms` 降至 `21.3 ms`（过滤 `4.6 ms`），`computer_get_window_state` 从 `1,686 ms` 降至 `15.5 ms`，`computer_status` 从 `119.7 ms` 降至 `4.9 ms`。',
        textEn:
          'Replaced macOS AppleScript subprocesses with native CoreGraphics / ApplicationServices FFI: `computer_list_windows` `20,000 ms` → `21.3 ms` (`4.6 ms` filtered), `computer_get_window_state` `1,686 ms` → `15.5 ms`, `computer_status` `119.7 ms` → `4.9 ms`.',
        version: '0.3.3',
      },
      {
        id: '033-p-git',
        category: 'performance',
        moduleZh: '代码与 Git',
        moduleEn: 'Code & Git',
        textZh:
          '消除大仓（如 93 个 worktree 的 `matehive`）卡顿：超过 4 个隔离副本默认折叠并内置搜索，Diff 引入 180 行窗口化渲染，Rust git 接口全量移入 `spawn_blocking` 并合并为 2 次 `porcelain=v2`（`git/context` `317 ms` → `194 ms`），增加 `512 KiB` diff 上限与 Git Studio `status` 预热去重。',
        textEn:
          'Eliminated large-worktree lag (e.g., 93 worktrees in `matehive`): >4 worktrees collapse into a searchable panel, Diff windows files at 180 lines, Rust git routes run inside `spawn_blocking` with 2-spawn `porcelain=v2` (`317 ms` → `194 ms`), `512 KiB` diff cap, and Git Studio status prefetch/dedup.',
        version: '0.3.3',
      },
      {
        id: '033-p-mcp',
        category: 'performance',
        moduleZh: 'Computer Use',
        moduleEn: 'Computer Use',
        textZh:
          '43 个自动化 MCP 工具（`computer_*` 18、`browser_*` 18、`android_*` 7）统一附加结构化 JSON 摘要，降低代理规划解析开销。',
        textEn:
          'Added structured JSON summaries across 43 automation MCP tools (`computer_*` 18, `browser_*` 18, `android_*` 7) to streamline agent planning.',
        version: '0.3.3',
      },
      {
        id: '033-x-ssh-tabs',
        category: 'fixes',
        moduleZh: 'SSH 运维',
        moduleEn: 'SSH Ops',
        textZh:
          '修复打开第二个终端同时挤出两个分屏窗口的问题：改为默认单栏标签切换，仅在 ≥2 个标签时开放分屏，同步修正 Pane 1 左序与顶部主机面包屑。',
        textEn:
          'Fixed opening a second terminal splitting the view unexpectedly: defaults to single-pane tabs, guards split-mode behind ≥2 tabs, and fixes Pane 1 left order and breadcrumb sync.',
        version: '0.3.3',
      },
      {
        id: '033-x-monitor-loop',
        category: 'fixes',
        moduleZh: 'SSH 运维',
        moduleEn: 'SSH Ops',
        textZh:
          '修复主机监控 `useEffect` 探针重复循环请求问题。',
        textEn:
          'Fixed the redundant `useEffect` probe loop in Host Monitor.',
        version: '0.3.3',
      },
      {
        id: '033-x-api',
        category: 'fixes',
        moduleZh: 'API Studio',
        moduleEn: 'API Studio',
        textZh:
          '补齐默认 `User-Agent`、`reqwest` `gzip`/`deflate` 自动解压、Chrome cURL `-b`/`-A`/`--compressed` 与受控 `queryParams`/环境变量编辑器，12/12 真实在线接口验证通过。',
        textEn:
          'Added default `User-Agent`, `reqwest` `gzip`/`deflate` decompression, Chrome cURL `-b`/`-A`/`--compressed` parsing, and controlled `queryParams`/env editor (12/12 real online APIs verified).',
        version: '0.3.3',
      },
      {
        id: '033-x-preferred-file',
        category: 'fixes',
        moduleZh: '代码与 Git',
        moduleEn: 'Code & Git',
        textZh:
          '修复从变更卡片点击「工作台」时忽略目标文件的问题，优先定位至 `preferredFilePath` 并延迟 `stashes` 避免抢占首屏。',
        textEn:
          'Fixed opening Git Studio from a change-set card ignoring the target file; now prioritizes `preferredFilePath` and defers `stashes` loading off the critical path.',
        version: '0.3.3',
      },
      {
        id: '033-s-dlp',
        category: 'security',
        moduleZh: '安全与审计',
        moduleEn: 'Security & Audit',
        textZh:
          'Knowledge Vault 写入前强制经过本地 DLP 脱敏，敏感凭据不落盘至 Markdown 实体档案；通过 200 轮 E2E 回归（`memory_vault_200_rounds_e2e.rs`）。',
        textEn:
          'All Knowledge Vault writes pass through local DLP scrubbing before persisting to Markdown; covered by 200-round E2E regression (`memory_vault_200_rounds_e2e.rs`).',
        version: '0.3.3',
      },
      {
        id: '033-s-loopback',
        category: 'security',
        moduleZh: '安全与审计',
        moduleEn: 'Security & Audit',
        textZh:
          '收紧 Codex 回环 MCP 自动放行范围至本机 MateOne 网关，保持外部调用受权限模式门控。',
        textEn:
          'Scoped Codex loopback MCP auto-approval strictly to the local MateOne gateway while keeping external calls gated by permission mode.',
        version: '0.3.3',
      },
    ],
  },
  {
    version: '0.3.2',
    date: '2026-12-29',
    entries: [
      {
        id: '032-f-git',
        category: 'features',
        moduleZh: '代码与 Git',
        moduleEn: 'Code & Git',
        textZh:
          '新增纯 Rust 4 页签代码与 Git 工作台：待提交与双栏 Diff、彩色 SVG 提交拓扑图、多标签虚拟化代码阅读器（按需 Blame）与统一 PR 工作台。',
        textEn:
          'Added pure-Rust 4-tab Code & Git workbench: Commit & dual Diff, SVG commit graph, GPU-virtualized Code Reader (on-demand Blame), and unified PR panel.',
        version: '0.3.2',
        ref: { label: 'v0.3.2', url: `${GITHUB_RELEASES}/v0.3.2` },
      },
      {
        id: '032-f-db',
        category: 'features',
        moduleZh: '数据库',
        moduleEn: 'Database',
        textZh:
          '零 OpenSSL 支持 PostgreSQL、MySQL、SQLite、ClickHouse、Redis、MSSQL 与 MongoDB，含自动发现、ER 关系图、SQL 控制台与 7 个 `db_*` MCP 工具。',
        textEn:
          'Zero-OpenSSL support for PostgreSQL, MySQL, SQLite, ClickHouse, Redis, MSSQL, and MongoDB with auto-discovery, SVG ER diagram, SQL console, and 7 `db_*` MCP tools.',
        version: '0.3.2',
      },
      {
        id: '032-f-api',
        category: 'features',
        moduleZh: 'API Studio',
        moduleEn: 'API Studio',
        textZh:
          '新增纯 Rust `server_workbench.rs`：HTTP 调试发送器、4 类断言、HAR 对比重放、PRD 验收清单、Docker/K8s 只读总览与统一日志中心。',
        textEn:
          'Added pure-Rust `server_workbench.rs`: HTTP runner, 4 assertions, HAR diff/replay, PRD AC checklist, Docker/K8s overview, and Unified Logs Center.',
        version: '0.3.2',
      },
      {
        id: '032-f-toolkit',
        category: 'features',
        moduleZh: '其他',
        moduleEn: 'Other',
        textZh:
          '新增 `⌘K` 极客离线工具箱（JWT、Cron、JSON Diff、正则、编解码/时间戳、本机端口）与 Artifacts 3D PBR 工作室（11 个 `artifact_*` MCP 工具）。',
        textEn:
          'Added `⌘K` offline DevToolkit (JWT, Cron, JSON Diff, Regex, Codec/Timestamp, Local Ports) and Artifacts 3D PBR studio (11 `artifact_*` MCP tools).',
        version: '0.3.2',
      },
      {
        id: '032-i-tables',
        category: 'improvements',
        moduleZh: '界面与主题',
        moduleEn: 'UI & Themes',
        textZh:
          '新增护眼绿主题、CJK 感知智能表格列宽与全屏弹窗、完整 GFM HTML 导出及桌面原生 PDF 打印（`desktop_print_webview`）。',
        textEn:
          'Added Eye-Care Green theme, CJK-aware Markdown table sizing with fullscreen modal, full GFM HTML export, and native PDF printing (`desktop_print_webview`).',
        version: '0.3.2',
      },
      {
        id: '032-p-bundle',
        category: 'performance',
        moduleZh: '界面与主题',
        moduleEn: 'UI & Themes',
        textZh:
          '懒加载多语包并拆分 Rolldown vendor 分块，主包 `index-*.js` 从 `3,881 kB` 降至 `1,754 kB`（gzip **−56.8%**）；Codex CLI 新增 `600s` TTL 预热池。',
        textEn:
          'Lazy-loaded locales and added Rolldown vendor splitting, shrinking `index-*.js` from `3,881 kB` to `1,754 kB` (**−56.8%** gzip); added Codex `600s` TTL prewarm pool.',
        version: '0.3.2',
      },
      {
        id: '032-x-resume',
        category: 'fixes',
        moduleZh: '其他',
        moduleEn: 'Other',
        textZh:
          '修复收件箱打开空白、二进制 PPTX/Office 交付物下载失败及百分号编码中文路径显示异常，并支持强退重启后自动续跑未完成任务。',
        textEn:
          'Fixed blank inbox remounts, binary PPTX/Office downloads, and percent-encoded non-ASCII paths; added force-quit auto-resume for interrupted turns.',
        version: '0.3.2',
      },
      {
        id: '032-s-db-audit',
        category: 'security',
        moduleZh: '安全与审计',
        moduleEn: 'Security & Audit',
        textZh:
          '数据库写操作启用 AST 级 SQL 守卫、三层防绕过敏感脱敏、TOCTOU 一次性审批令牌与 SHA-256 哈希链审计账本。',
        textEn:
          'Enabled AST SQL guard, 3-layer anti-bypass masking, TOCTOU approval tokens, and SHA-256 hash-chained audit ledger for database operations.',
        version: '0.3.2',
      },
    ],
  },
  {
    version: '0.3.1',
    date: '2026-12-27',
    entries: [
      {
        id: '031-f-ssh',
        category: 'features',
        moduleZh: 'SSH 运维',
        moduleEn: 'SSH Ops',
        textZh:
          '新增纯 Rust 跨平台 SSH 运维工作台（零 C 依赖）：多标签 WebGL 终端、双栏 SFTP、高危对抗性审查门禁、审计回放与 13 个 `ssh_*` MCP 工具。',
        textEn:
          'Added pure-Rust cross-platform SSH workbench (zero C deps): multi-tab WebGL terminal, dual-pane SFTP, adversarial review gate, session replay, and 13 `ssh_*` MCP tools.',
        version: '0.3.1',
        ref: { label: 'v0.3.1', url: `${GITHUB_RELEASES}/v0.3.1` },
      },
      {
        id: '031-f-browser',
        category: 'features',
        moduleZh: 'Computer Use',
        moduleEn: 'Computer Use',
        textZh:
          '内置 MV3 浏览器扩展与隔离 Chrome CDP 引擎（18 个 `browser_*` 工具），打通三端 Computer Use（18 个）与 Android ADB（7 个）。',
        textEn:
          'Bundled MV3 browser extension & isolated Chrome CDP backend (`18 browser_*`), plus 3-OS Computer Use (`18`) and Android ADB (`7`).',
        version: '0.3.1',
      },
      {
        id: '031-s-remote',
        category: 'security',
        moduleZh: '安全与审计',
        moduleEn: 'Security & Audit',
        textZh:
          '单端口家庭远程网关引入配对解锁门禁、Wake-on-LAN（WOL）与 SSH 节点密钥管理。',
        textEn:
          'Single-port home remote gateway adds pairing unlock gate, Wake-on-LAN (WOL), and SSH peer key management.',
        version: '0.3.1',
      },
    ],
  },
];

export function aggregateReleaseNotes(
  bundles: readonly ReleaseVersionBundle[],
  isZh: boolean,
): AggregatedCategoryGroup[] {
  const result: AggregatedCategoryGroup[] = [];

  for (const category of CATEGORY_ORDER) {
    const moduleMap = new Map<string, ReleaseNoteEntry[]>();
    let count = 0;

    for (const bundle of bundles) {
      for (const entry of bundle.entries) {
        if (entry.category !== category) continue;
        count += 1;
        const modLabel = isZh ? entry.moduleZh : entry.moduleEn;
        const list = moduleMap.get(modLabel) ?? [];
        list.push(entry);
        moduleMap.set(modLabel, list);
      }
    }

    if (count === 0) continue;

    const modules: AggregatedModuleGroup[] = [];
    let idx = 0;
    for (const [label, entries] of moduleMap.entries()) {
      modules.push({
        id: `${category}-${idx}`,
        label,
        entries,
      });
      idx += 1;
    }

    result.push({ category, count, modules });
  }

  return result;
}

function classifyBulletCategory(text: string): ReleaseNoteCategory {
  const lower = text.toLowerCase();
  if (/(security|dlp|audit|mask|toctou|auth|安全|脱敏|审计|鉴权|权限)/.test(lower)) {
    return 'security';
  }
  if (/(perf|faster|latency|speed|memory|bundle|cache|性能|提速|加速|瘦身|耗时|缓存|优化)/.test(lower)) {
    return 'performance';
  }
  if (/(fix|bug|crash|loop|broken|修复|解决|异常|崩溃|误判)/.test(lower)) {
    return 'fixes';
  }
  if (/(add|new|introduc|launch|新增|引入|上线|内置)/.test(lower)) {
    return 'features';
  }
  return 'improvements';
}

export function parseMarkdownReleaseNotes(
  version: string,
  markdown: string,
  date = '',
): ReleaseVersionBundle {
  const cleanVer = version.replace(/^v/i, '').trim() || '0.0.0';
  const entries: ReleaseNoteEntry[] = [];
  let idx = 0;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (!bulletMatch) continue;
    const text = bulletMatch[1].trim();
    if (!text) continue;
    const category = classifyBulletCategory(text);
    entries.push({
      id: `remote-${cleanVer}-${idx}`,
      category,
      moduleZh: '更新摘要',
      moduleEn: 'Release Notes',
      textZh: text,
      textEn: text,
      version: cleanVer,
    });
    idx += 1;
  }

  if (entries.length === 0 && markdown.trim()) {
    const fallback = markdown.trim();
    entries.push({
      id: `remote-${cleanVer}-0`,
      category: 'improvements',
      moduleZh: '更新摘要',
      moduleEn: 'Release Notes',
      textZh: fallback,
      textEn: fallback,
      version: cleanVer,
    });
  }

  return {
    version: cleanVer,
    date,
    entries,
  };
}

export function getLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isDismissedToday(storage?: Storage | null, now?: Date): boolean {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;
  try {
    return store.getItem(WHATS_NEW_DISMISSED_DAY_KEY) === getLocalDateKey(now);
  } catch {
    return false;
  }
}

export function setDismissedToday(
  dismissed: boolean,
  storage?: Storage | null,
  now?: Date,
): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    if (dismissed) {
      store.setItem(WHATS_NEW_DISMISSED_DAY_KEY, getLocalDateKey(now));
    } else {
      store.removeItem(WHATS_NEW_DISMISSED_DAY_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function shouldAutoOpenWhatsNew(
  currentVersion: string,
  storage?: Storage | null,
  now?: Date,
): boolean {
  const clean = currentVersion.replace(/^v/i, '').trim();
  if (!clean || /-SNAPSHOT$/i.test(clean)) return false;
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;
  if (isDismissedToday(store, now)) return false;
  try {
    const lastSeen = store.getItem(WHATS_NEW_LAST_SEEN_VERSION_KEY);
    if (!lastSeen) return false; // do not surprise brand-new users on first launch
    return lastSeen !== clean;
  } catch {
    return false;
  }
}

export function markWhatsNewSeen(version: string, storage?: Storage | null): void {
  const clean = version.replace(/^v/i, '').trim();
  if (!clean) return;
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(WHATS_NEW_LAST_SEEN_VERSION_KEY, clean);
  } catch {
    // ignore storage quota errors
  }
}

let cachedUpdateInfo: DesktopAppUpdateInfo | null = null;

export function getCachedDesktopUpdateInfo(): DesktopAppUpdateInfo | null {
  return cachedUpdateInfo;
}

export function publishDesktopUpdateInfo(info: DesktopAppUpdateInfo | null): void {
  cachedUpdateInfo = info;
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<DesktopAppUpdateInfo | null>(UPDATE_STATUS_CHANGED_EVENT, { detail: info }),
  );
}

export function openWhatsNewModal(detail: OpenWhatsNewDetail = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<OpenWhatsNewDetail>(OPEN_WHATS_NEW_EVENT, { detail }));
}
