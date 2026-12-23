"""Capture real MateOne UI screenshots (5 languages) and live demo video clips.

Drives the actual running MateOne React workspace at http://127.0.0.1:5173 inside an
isolated Playwright browser context. Uses page.route to supply deterministic local
fixture state to the real components so ~/.mateone/ is never touched.
"""

from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, Route, sync_playwright

STUDIO_DIR = Path(__file__).resolve().parent
CAPTURE_DIR = STUDIO_DIR / ".tmp_captures"
VIDEO_DIR = STUDIO_DIR / ".tmp_video"
APP_URL = "http://127.0.0.1:5173"
LANGUAGES = ("en", "zh-CN", "ja", "es", "ko")

DIFF_TEXT = """diff --git a/src/store/undoManager.ts b/src/store/undoManager.ts
index 4b129c1..9e78f32 100644
--- a/src/store/undoManager.ts
+++ b/src/store/undoManager.ts
@@ -18,12 +18,18 @@ export interface UndoEntry {
   expiresAt: number;
 }

-let activeTimer: ReturnType<typeof setTimeout> | null = null;
+const activeTimers = new Map<string, ReturnType<typeof setTimeout>>();

 export function scheduleUndo(noteId: string, onExpire: () => void, ms = 10_000) {
-  if (activeTimer) clearTimeout(activeTimer);
-  activeTimer = setTimeout(() => {
-    activeTimer = null;
+  const prev = activeTimers.get(noteId);
+  if (prev) clearTimeout(prev);
+  const handle = setTimeout(() => {
+    activeTimers.delete(noteId);
     onExpire();
   }, ms);
+  activeTimers.set(noteId, handle);
 }
+
+export function cancelUndo(noteId: string) {
+  const handle = activeTimers.get(noteId);
+  if (handle) { clearTimeout(handle); activeTimers.delete(noteId); }
+}
diff --git a/src/store/undoManager.test.ts b/src/store/undoManager.test.ts
new file mode 100644
index 0000000..c1a892b
--- /dev/null
+++ b/src/store/undoManager.test.ts
@@ -0,0 +1,11 @@
+import { describe, expect, it, vi } from 'vitest';
+import { cancelUndo, scheduleUndo } from './undoManager';
+
+describe('undoManager', () => {
+  it('keeps independent 10s timers per note', () => {
+    vi.useFakeTimers();
+    const a = vi.fn(); const b = vi.fn();
+    scheduleUndo('report', a, 10_000);
+    vi.advanceTimersByTime(6_000);
+    scheduleUndo('budget', b, 10_000);
+    cancelUndo('budget');
+    vi.advanceTimersByTime(3_999);
+    expect(a).not.toHaveBeenCalled();
+    vi.advanceTimersByTime(1);
+    expect(a).toHaveBeenCalledTimes(1);
+  });
+});
"""

LOCALE_TEXT: dict[str, dict[str, Any]] = {
    "en": {
        "session_title": "Fix undo timer race condition",
        "user_q": "Deleting Report at 0s and Budget at 6s cancels Report's Undo early. Trace the timer bug, patch it with per-note timers, and verify with a test.",
        "assistant_a": (
            "Found the root cause in `src/store/undoManager.ts`: a single module-level `activeTimer` handle was cleared whenever a second deletion arrived.\n\n"
            "### Fix applied\n"
            "- Replaced the singleton timer with `Map<string, ReturnType<typeof setTimeout>>` keyed by `noteId`.\n"
            "- Added `cancelUndo(noteId)` so restoring **Budget** at 9s leaves **Report** intact until second 10.\n"
            "- Added regression test `src/store/undoManager.test.ts` covering interleaved deletions.\n\n"
            "```ts\nconst prev = activeTimers.get(noteId);\nif (prev) clearTimeout(prev);\nactiveTimers.set(noteId, setTimeout(expire, 10_000));\n```\n"
        ),
        "arena_q": "Delete Report at 0s, Budget at 6s. At 9s press Undo. Which design preserves the 10-second guarantee?",
        "arena_left": (
            "### Per-note timer map (Recommended)\n"
            "Store one timeout per `noteId` inside `Map<string, Timeout>`.\n\n"
            "- **t = 6s**: Budget starts its own 10s timer; Report keeps 4s remaining.\n"
            "- **t = 9s**: Restoring Budget clears only `timers.get('budget')`.\n"
            "- **t = 10s**: Report expires on schedule — exact spec compliance.\n\n"
            "```ts\nconst timers = new Map<string, ReturnType<typeof setTimeout>>();\n```"
        ),
        "arena_right": (
            "### Shared queue with deadline timestamps\n"
            "Keep a single `setInterval` sweep over a `Map<string, number>` of `expiresAt` values.\n\n"
            "- **t = 6s**: Both entries remain in the queue with distinct deadlines.\n"
            "- **t = 9s**: Restoring Budget removes only its row; Report keeps 1s left.\n"
            "- **Tradeoff**: Slightly less timer churn at scale, 50ms jitter on expiry.\n\n"
            "```ts\ndeadlines.set(noteId, Date.now() + 10_000);\n```"
        ),
        "team_title": "Undo Race Fix Squad",
        "team_synthesis": "All three worktree checks passed. Isolated timer map fixes the race with zero regressions and 100% deterministic fake-timer coverage.",
        "w_tasks": [
            "Trace undo timer lifecycle",
            "Implement per-note timer map",
            "Add regression test suite",
        ],
        "plan_msg": "Split into 3 isolated worktrees: audit, fix, verify.",
        "w_reports": [
            "Traced `undoManager.ts:21` — singleton `activeTimer` is overwritten on consecutive deletions.",
            "Implemented `Map<string, Timeout>` with `cancelUndo(noteId)` in `worktree/fix` (+18/-6).",
            "Regression test passes: Report survives Budget restore at 9s and expires cleanly at 10s.",
        ],
        "wf_name": "Release verification",
        "wf_desc": "Undo fix · v0.2.0",
    },
    "zh-CN": {
        "session_title": "修复撤销计时器竞争",
        "user_q": "第 0 秒删「周报」、第 6 秒删「预算」会导致「周报」撤销提前消失。请定位原因、改成按笔记独立计时，并补回归测试。",
        "assistant_a": (
            "已在 `src/store/undoManager.ts` 定位根因：模块级单例 `activeTimer` 在第二次删除时直接清除了上一条笔记的定时器。\n\n"
            "### 已完成修复\n"
            "- 改用按 `noteId` 索引的 `Map<string, ReturnType<typeof setTimeout>>` 独立管理计时器。\n"
            "- 新增 `cancelUndo(noteId)`，确保第 9 秒撤销**预算**不影响**周报**在第 10 秒到期。\n"
            "- 新增回归测试 `src/store/undoManager.test.ts` 覆盖连续删除与交叉恢复。\n\n"
            "```ts\nconst prev = activeTimers.get(noteId);\nif (prev) clearTimeout(prev);\nactiveTimers.set(noteId, setTimeout(expire, 10_000));\n```\n"
        ),
        "arena_q": "第 0 秒删「周报」，第 6 秒删「预算」，第 9 秒点撤销。哪种设计能保证 10 秒撤销承诺？",
        "arena_left": (
            "### 按笔记独立 Timer Map（推荐）\n"
            "每个 `noteId` 维护独立的 `setTimeout` 句柄，彻底解耦生命周期。\n\n"
            "- **t = 6s**：预算启动独立 10s 计时；周报仍剩 4s。\n"
            "- **t = 9s**：恢复预算仅清理 `timers.get('budget')`。\n"
            "- **t = 10s**：周报准时过期，严格符合产品规格。\n\n"
            "```ts\nconst timers = new Map<string, ReturnType<typeof setTimeout>>();\n```"
        ),
        "arena_right": (
            "### 统一过期时间戳轮询队列\n"
            "使用单个定时器按 `expiresAt` 时间戳扫描 `Map<string, number>`。\n\n"
            "- **t = 6s**：两条记录各自保存到期时间。\n"
            "- **t = 9s**：恢复预算仅移除对应记录，周报保留剩余 1s。\n"
            "- **权衡**：高并发下句柄更少，但存在 50ms 轮询误差。\n\n"
            "```ts\ndeadlines.set(noteId, Date.now() + 10_000);\n```"
        ),
        "team_title": "撤销竞争修复小队",
        "team_synthesis": "三条隔离工作树全部通过校验。独立 Timer Map 彻底修复竞争问题，回归测试全绿，可进入审批合并。",
        "w_tasks": [
            "追踪撤销计时器生命周期",
            "实现按笔记独立 Timer Map",
            "补齐并发回归测试套件",
        ],
        "plan_msg": "拆分为 3 条隔离工作树并行执行：审计、修复、验证。",
        "w_reports": [
            "已定位 `undoManager.ts:21`：单例 `activeTimer` 会在连续删除时互相覆盖。",
            "已在 `worktree/fix` 实现按笔记隔离的 `Map` 与 `cancelUndo(noteId)`（+18/-6）。",
            "回归测试通过：第 9 秒恢复预算后，周报准确保持到第 10 秒到期。",
        ],
        "wf_name": "发布校验流",
        "wf_desc": "撤销修复 · v0.2.0",
    },
    "ja": {
        "session_title": "Undo タイマー競合を修正",
        "user_q": "0秒で週報、6秒で予算を削除すると週報の取消が早期に消えます。原因特定・メモ別タイマー化・回帰テストをお願いします。",
        "assistant_a": (
            "`src/store/undoManager.ts` の単一 `activeTimer` が 2 件目の削除で上書きされていたのが原因です。\n\n"
            "### 修正内容\n"
            "- `noteId` ごとの `Map<string, ReturnType<typeof setTimeout>>` へ変更。\n"
            "- `cancelUndo(noteId)` を追加し、9秒目の**予算**復元後も**週報**は10秒目まで有効。\n"
            "- `src/store/undoManager.test.ts` に連続削除テストを追加。\n"
        ),
        "arena_q": "0秒で週報、6秒で予算を削除。9秒目に元に戻すとき、10秒保証を守る設計は？",
        "arena_left": (
            "### メモ別 Timer Map（推奨）\n"
            "`noteId` ごとに独立したタイマーを保持します。\n\n"
            "- **t = 6s**: 予算が独立タイマー開始。週報は残り4秒。\n"
            "- **t = 9s**: 予算復元時は予算のタイマーのみ解除。\n"
            "- **t = 10s**: 週報が仕様通りに期限切れ。"
        ),
        "arena_right": (
            "### 期限タイムスタンプ掃引キュー\n"
            "単一インターバルで `expiresAt` を走査します。\n\n"
            "- **t = 6s**: 両エントリが別々の期限を保持。\n"
            "- **t = 9s**: 予算の行のみ削除し、週報は1秒残存。\n"
            "- **特徴**: 大量削除時に軽量だが約50msの揺らぎ。"
        ),
        "team_title": "Undo 競合修正チーム",
        "team_synthesis": "3 つの独立 Worktree がすべて完了。メモ別 Timer Map により競合は解消され、回帰テストも成功しています。",
        "w_tasks": [
            "タイマーの寿命と競合箇所を追跡",
            "メモ別 Timer Map を実装",
            "回帰テストスイートを追加",
        ],
        "plan_msg": "3 つの独立 Worktree に分割：監査・修正・検証。",
        "w_reports": [
            "`undoManager.ts:21` の単一タイマー上書きを確認。",
            "`worktree/fix` で `Map` 化と `cancelUndo` を実装 (+18/-6)。",
            "回帰テスト通過：9秒目の予算復元後も週報は10秒目まで保持。",
        ],
        "wf_name": "リリース検証",
        "wf_desc": "Undo 修正 · v0.2.0",
    },
    "es": {
        "session_title": "Corregir carrera del timer Undo",
        "user_q": "Borrar Informe a los 0s y Presupuesto a los 6s cancela Deshacer antes de tiempo. Localiza el fallo, separa los timers y añade prueba.",
        "assistant_a": (
            "Causa raíz en `src/store/undoManager.ts`: un único `activeTimer` global se limpiaba al llegar un segundo borrado.\n\n"
            "### Corrección aplicada\n"
            "- Reemplazado por `Map<string, ReturnType<typeof setTimeout>>` por `noteId`.\n"
            "- Añadido `cancelUndo(noteId)` para mantener **Informe** intacto hasta los 10s.\n"
            "- Añadida prueba de regresión `src/store/undoManager.test.ts`.\n"
        ),
        "arena_q": "Borras Informe a los 0s y Presupuesto a los 6s. ¿Qué diseño mantiene la garantía de 10s?",
        "arena_left": (
            "### Mapa de timers por nota (Recomendado)\n"
            "Un temporizador independiente por `noteId`.\n\n"
            "- **t = 6s**: Presupuesto inicia 10s; Informe mantiene 4s.\n"
            "- **t = 9s**: Restaurar Presupuesto solo limpia su timer.\n"
            "- **t = 10s**: Informe expira exactamente a tiempo."
        ),
        "arena_right": (
            "### Cola única con marcas de tiempo\n"
            "Un solo intervalo recorre los valores `expiresAt`.\n\n"
            "- **t = 6s**: Ambas notas conservan plazos distintos.\n"
            "- **t = 9s**: Se elimina solo Presupuesto.\n"
            "- **Compromiso**: Menos handles, variación de 50ms."
        ),
        "team_title": "Equipo Fix Undo",
        "team_synthesis": "Los 3 worktrees finalizaron sin errores. El mapa por nota resuelve la carrera con cobertura determinista.",
        "w_tasks": [
            "Trazar ciclo de vida del timer",
            "Implementar mapa de timers por nota",
            "Añadir pruebas de regresión",
        ],
        "plan_msg": "Dividido en 3 worktrees aislados: auditoría, corrección y verificación.",
        "w_reports": [
            "Localizado en `undoManager.ts:21`: el handle único se sobrescribe.",
            "Implementado `Map` y `cancelUndo` en `worktree/fix` (+18/-6).",
            "Pruebas en verde: Informe dura exactamente hasta el segundo 10.",
        ],
        "wf_name": "Verificación release",
        "wf_desc": "Fix Undo · v0.2.0",
    },
    "ko": {
        "session_title": "실행 취소 타이머 경쟁 수정",
        "user_q": "0초에 보고서, 6초에 예산을 지우면 보고서 실행 취소가 일찍 사라집니다. 원인 파악, 메모별 타이머 분리, 테스트를 부탁해요.",
        "assistant_a": (
            "`src/store/undoManager.ts`의 전역 단일 `activeTimer`가 두 번째 삭제에서 덮어써지던 것이 원인입니다.\n\n"
            "### 수정 사항\n"
            "- `noteId` 기반 `Map<string, ReturnType<typeof setTimeout>>`으로 분리.\n"
            "- `cancelUndo(noteId)` 추가로 9초에 **예산** 복구 후에도 **보고서**는 10초까지 유지.\n"
            "- `src/store/undoManager.test.ts` 회귀 테스트 추가.\n"
        ),
        "arena_q": "0초에 보고서, 6초에 예산을 삭제. 9초에 복구할 때 10초 보장을 지키는 설계는?",
        "arena_left": (
            "### 메모별 Timer Map (권장)\n"
            "`noteId`마다 독립 타이머를 유지합니다.\n\n"
            "- **t = 6s**: 예산 10초 시작, 보고서 4초 잔여.\n"
            "- **t = 9s**: 예산 복구 시 예산 타이머만 해제.\n"
            "- **t = 10s**: 보고서가 정확히 만료됨."
        ),
        "arena_right": (
            "### 만료 타임스탬프 스윕 큐\n"
            "단일 인터벌로 `expiresAt`를 검사합니다.\n\n"
            "- **t = 6s**: 두 항목이 별도 만료 시간을 유지.\n"
            "- **t = 9s**: 예산 항목만 제거하고 보고서는 1초 유지.\n"
            "- **특징**: 타이머 수는 적지만 약 50ms 오차 가능."
        ),
        "team_title": "Undo 경쟁 수정 팀",
        "team_synthesis": "3개 격리 워크트리 모두 통과했습니다. 독립 Timer Map으로 경쟁 조건이 해소되고 테스트가 모두 성공했습니다.",
        "w_tasks": [
            "타이머 수명 주기 및 경쟁 추적",
            "메모별 Timer Map 구현",
            "회귀 테스트 스위트 추가",
        ],
        "plan_msg": "3개 격리 워크트리로 분할: 감사·수정·검증.",
        "w_reports": [
            "`undoManager.ts:21` 단일 타이머 덮어쓰기 확인.",
            "`worktree/fix`에서 `Map` 분리 및 `cancelUndo` 구현 (+18/-6).",
            "회귀 테스트 통과: 9초 복구 이후에도 보고서 10초 보장.",
        ],
        "wf_name": "릴리스 검증",
        "wf_desc": "Undo 수정 · v0.2.0",
    },
}


def build_local_fixtures(lang: str) -> dict[str, Any]:
    tx = LOCALE_TEXT[lang]
    now = int(time.time() * 1000)
    t_id = "team_undo_demo"
    wf_id = "wf_release_demo"
    sess_id = "sess_undo_demo"

    tool_calls = [
        {
            "toolCallId": "tc_1",
            "toolName": "read_file",
            "inputPreview": "src/store/undoManager.ts",
            "outputPreview": "let activeTimer: ReturnType<typeof setTimeout> | null = null;",
            "status": "done",
        },
        {
            "toolCallId": "tc_2",
            "toolName": "shell",
            "inputPreview": "npm test -- undoManager.test.ts",
            "outputPreview": "PASS  src/store/undoManager.test.ts (1 passed, 1 total)",
            "status": "done",
        },
    ]

    wf_def = json.dumps(
        {
            "nodes": [
                {"id": "plan", "label": "Plan Task", "nodeType": "FAN_OUT"},
                {"id": "rust", "label": "Rust Audit", "nodeType": "AGENT"},
                {"id": "java", "label": "Java Audit", "nodeType": "TOOL"},
                {"id": "gate", "label": "Human Gate", "nodeType": "APPROVAL"},
                {"id": "ship", "label": "Merge & Ship", "nodeType": "MERGE"},
            ],
            "edges": [
                {"from": "plan", "to": "rust"},
                {"from": "plan", "to": "java"},
                {"from": "rust", "to": "gate"},
                {"from": "java", "to": "gate"},
                {"from": "gate", "to": "ship"},
            ],
        },
        indent=2,
    )

    state = {
        "sessions": [
            {
                "id": sess_id,
                "accountId": "local",
                "title": tx["session_title"],
                "harnessKind": "claude-code",
                "providerId": None,
                "modelId": "claude-sonnet-4-5",
                "workingDir": "/Users/dev/workspace/notes-app",
                "status": "active",
                "snoozedUntil": None,
                "archivedAt": None,
                "lastUserMessageAt": now - 90_000,
                "lastAssistantMessageAt": now - 45_000,
                "createdAt": now - 180_000,
                "updatedAt": now - 45_000,
                "source": "desktop",
                "imInboxBound": False,
            }
        ],
        "messages": {
            sess_id: [
                {
                    "id": "m_u1",
                    "sessionId": sess_id,
                    "seq": 1,
                    "role": "user",
                    "harnessKind": None,
                    "senderName": "You",
                    "contentText": tx["user_q"],
                    "usageJson": None,
                    "createdAt": now - 90_000,
                },
                {
                    "id": "m_a1",
                    "sessionId": sess_id,
                    "seq": 2,
                    "role": "assistant",
                    "harnessKind": "claude-code",
                    "senderName": "Claude Code",
                    "contentText": tx["assistant_a"],
                    "toolCallsJson": json.dumps(tool_calls),
                    "usageJson": json.dumps({
                        "live": True,
                        "engine": "claude-code",
                        "model": "claude-sonnet-4-5",
                        "inputTokens": 4820,
                        "outputTokens": 612,
                        "costUsdMicros": 18400,
                    }),
                    "createdAt": now - 45_000,
                },
            ]
        },
        "bots": [
            {
                "id": "bot_arch",
                "name": "Architect",
                "rolePrompt": "System architecture & race condition auditor",
                "systemPrompt": "Inspect code boundaries and timer lifecycles.",
                "defaultHarness": "claude-code",
                "defaultModel": None,
                "avatarEmoji": None,
                "version": 1,
                "createdAt": now - 86_400_000,
                "updatedAt": now - 86_400_000,
            }
        ],
        "providers": [],
        "favorites": [],
        "memories": [],
        "goals": [],
        "imBindings": [],
        "imMessages": {},
        "imDefaults": {
            "defaultBotId": None,
            "defaultWorkingDir": None,
            "groupPolicy": "mention_only",
            "autoChunk": True,
        },
        "workflows": [
            {
                "id": wf_id,
                "tenantId": None,
                "accountId": "local",
                "name": tx["wf_name"],
                "description": tx["wf_desc"],
                "definitionJson": wf_def,
                "status": "ACTIVE",
                "createdAt": now - 300_000,
                "updatedAt": now - 60_000,
            }
        ],
        "workflowRuns": [
            {
                "id": "run-undo-042",
                "dagId": wf_id,
                "status": "WAITING_APPROVAL",
                "nodeStatesJson": json.dumps(
                    {
                        "plan": "COMPLETED",
                        "rust": "COMPLETED",
                        "java": "COMPLETED",
                        "gate": "WAITING_APPROVAL",
                        "ship": "PENDING",
                    }
                ),
                "createdAt": now - 55_000,
                "finishedAt": None,
            }
        ],
        "orcaTeams": [
            {
                "id": t_id,
                "sessionId": sess_id,
                "accountId": "local",
                "title": tx["team_title"],
                "leadHarness": "claude-code",
                "status": "active",
                "lastSynthesis": tx["team_synthesis"],
                "lastSynthesisAtMs": now - 15_000,
                "createdAt": now - 240_000,
                "updatedAt": now - 15_000,
            }
        ],
        "orcaWorkers": [
            {
                "id": "w_arch",
                "teamId": t_id,
                "name": "architect-audit",
                "role": "reviewer",
                "harnessKind": "claude-code",
                "modelId": "claude-sonnet-4-5",
                "worktreePath": "/Users/dev/workspace/notes-app/.worktrees/audit",
                "worktreeBranch": "wt/audit",
                "hostDeviceId": None,
                "permissionMode": "plan",
                "status": "done",
                "assignedTask": tx["w_tasks"][0],
                "attentionAckAt": None,
                "lastReportText": tx["w_reports"][0],
                "needsAttention": False,
                "createdAt": now - 230_000,
                "updatedAt": now - 50_000,
            },
            {
                "id": "w_eng",
                "teamId": t_id,
                "name": "codex-fix",
                "role": "implementer",
                "harnessKind": "codex",
                "modelId": "gpt-5-codex",
                "worktreePath": "/Users/dev/workspace/notes-app/.worktrees/fix",
                "worktreeBranch": "wt/fix",
                "hostDeviceId": None,
                "permissionMode": "acceptEdits",
                "status": "done",
                "assignedTask": tx["w_tasks"][1],
                "attentionAckAt": None,
                "lastReportText": tx["w_reports"][1],
                "needsAttention": False,
                "createdAt": now - 220_000,
                "updatedAt": now - 30_000,
            },
            {
                "id": "w_qa",
                "teamId": t_id,
                "name": "ollama-verify",
                "role": "tester",
                "harnessKind": "opencode",
                "modelId": "qwen2.5-coder:32b",
                "worktreePath": "/Users/dev/workspace/notes-app/.worktrees/verify",
                "worktreeBranch": "wt/verify",
                "hostDeviceId": None,
                "permissionMode": "plan",
                "status": "done",
                "assignedTask": tx["w_tasks"][2],
                "attentionAckAt": None,
                "lastReportText": tx["w_reports"][2],
                "needsAttention": False,
                "createdAt": now - 210_000,
                "updatedAt": now - 18_000,
            },
        ],
        "orcaMessages": [
            {
                "id": "om_1",
                "teamId": t_id,
                "senderName": "Lead · Claude Code",
                "kind": "plan",
                "content": tx["plan_msg"],
                "createdAtMs": now - 200_000,
            },
            {
                "id": "om_2",
                "teamId": t_id,
                "workerId": "w_eng",
                "senderName": "codex-fix",
                "kind": "report",
                "content": tx["w_reports"][1],
                "createdAtMs": now - 30_000,
            },
            {
                "id": "om_3",
                "teamId": t_id,
                "senderName": "Lead · Claude Code",
                "kind": "synthesis",
                "content": tx["team_synthesis"],
                "createdAtMs": now - 15_000,
            },
        ],
    }
    return state


def make_sse_body(text: str, harness: str, duration_ms: int, out_tokens: int) -> str:
    turn_id = f"turn_{harness}"
    chunks = [text[i : i + 28] for i in range(0, len(text), 28)]
    lines = [
        f"event: start\ndata: {json.dumps({'type': 'start', 'turn_id': turn_id, 'harness': harness, 'binary': harness, 'pid': 4242})}\n\n",
        f"event: tool_call\ndata: {json.dumps({'type': 'tool_call', 'tool_call_id': 'tc_a', 'tool_name': 'read_file', 'input_preview': 'src/store/undoManager.ts'})}\n\n",
        f"event: tool_result\ndata: {json.dumps({'type': 'tool_result', 'tool_call_id': 'tc_a', 'tool_name': 'read_file', 'output_preview': 'activeTimer singleton found at line 21', 'is_error': False})}\n\n",
    ]
    for ch in chunks:
        lines.append(f"event: delta\ndata: {json.dumps({'type': 'delta', 'delta': ch})}\n\n")
    lines.append(
        f"event: done\ndata: {json.dumps({'type': 'done', 'turn_id': turn_id, 'harness': harness, 'final_text': text, 'input_tokens': 1240, 'output_tokens': out_tokens, 'duration_ms': duration_ms, 'exit_code': 0})}\n\n"
    )
    return "".join(lines)


def install_routes(page: Page, lang: str, state: dict[str, Any]) -> None:
    tx = LOCALE_TEXT[lang]
    caps = {
        "streaming": True,
        "tools": True,
        "resume": True,
        "worktrees": True,
        "planMode": True,
        "effort": True,
        "customBaseUrl": True,
        "cancel": True,
        "permissionModes": ["default", "plan", "acceptEdits"],
    }
    harnesses = [
        {"kind": "claude-code", "binary": "claude", "displayName": "Claude Code", "available": True, "loggedIn": True, "version": "2.1.0", "resolvedPath": "/usr/local/bin/claude", "protocol": "stream-json", "detectedModel": "claude-sonnet-4-5", "defaultModels": ["claude-sonnet-4-5"], "capabilities": caps},
        {"kind": "codex", "binary": "codex", "displayName": "Codex CLI", "available": True, "loggedIn": True, "version": "2.1.0", "resolvedPath": "/usr/local/bin/codex", "protocol": "app-server-jsonrpc", "detectedModel": "gpt-5-codex", "defaultModels": ["gpt-5-codex"], "capabilities": caps},
        {"kind": "opencode", "binary": "opencode", "displayName": "OpenCode", "available": True, "loggedIn": True, "version": "2.1.0", "resolvedPath": "/usr/local/bin/opencode", "protocol": "acp-stdio", "detectedModel": "qwen2.5-coder:32b", "defaultModels": ["qwen2.5-coder:32b"], "capabilities": caps},
        {"kind": "gemini-cli", "binary": "gemini", "displayName": "Gemini CLI", "available": True, "loggedIn": True, "version": "2.1.0", "resolvedPath": "/usr/local/bin/gemini", "protocol": "acp-stdio", "detectedModel": "gemini-2.5-pro", "defaultModels": ["gemini-2.5-pro"], "capabilities": caps},
    ]

    def fulfill_json(route: Route, payload: Any, status: int = 200) -> None:
        route.fulfill(
            status=status,
            headers={
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Headers": "*",
                "Access-Control-Allow-Methods": "*",
            },
            body=json.dumps(payload),
        )

    stream_seq = [0]

    def handle_runtime(route: Route) -> None:
        req = route.request
        if req.method == "OPTIONS":
            fulfill_json(route, {})
            return
        url = req.url
        if "/health" in url:
            fulfill_json(route, {"status": "ok", "service": "mateone-agent-runtime", "active_sessions": 1, "harnesses": 30, "cwd": "/Users/dev/workspace/notes-app"})
        elif "/v1/harnesses/local-cli" in url:
            fulfill_json(route, harnesses)
        elif "/v1/harnesses" in url:
            fulfill_json(route, harnesses)
        elif "/v1/git/context" in url:
            fulfill_json(route, {
                "repo_root": "/Users/dev/workspace/notes-app",
                "branch": "fix/undo-timer",
                "head_commit": "9e78f32",
                "dirty": True,
                "changed_files": ["src/store/undoManager.ts", "src/store/undoManager.test.ts"],
            })
        elif "/v1/git/diff" in url:
            fulfill_json(route, {"diff": DIFF_TEXT})
        elif "/v1/git/worktrees" in url:
            fulfill_json(route, [
                {"path": "/Users/dev/workspace/notes-app", "branch": "fix/undo-timer", "head": "9e78f32", "is_main": True},
                {"path": "/Users/dev/workspace/notes-app/.worktrees/audit", "branch": "wt/audit", "head": "9e78f32", "is_main": False},
                {"path": "/Users/dev/workspace/notes-app/.worktrees/fix", "branch": "wt/fix", "head": "4b129c1", "is_main": False},
                {"path": "/Users/dev/workspace/notes-app/.worktrees/verify", "branch": "wt/verify", "head": "c1a892b", "is_main": False},
            ])
        elif "/v1/files/tree" in url:
            fulfill_json(route, [
                {"relative_path": "src/store/undoManager.ts", "is_dir": False, "size": 1024},
                {"relative_path": "src/store/undoManager.test.ts", "is_dir": False, "size": 640},
                {"relative_path": "package.json", "is_dir": False, "size": 412},
            ])
        elif "/v1/cli/turns/stream" in url:
            try:
                body = json.loads(req.post_data or "{}")
            except Exception:
                body = {}
            hk = str(body.get("harnessKind") or body.get("harness_kind") or "claude-code")
            idx = stream_seq[0]
            stream_seq[0] += 1
            if idx % 2 == 1:
                time.sleep(0.55)
                sse = make_sse_body(tx["arena_right"], "codex", 1600, 148)
            else:
                time.sleep(1.05)
                sse = make_sse_body(tx["arena_left"], hk, 1050, 162)
            route.fulfill(
                status=200,
                headers={
                    "Content-Type": "text/event-stream",
                    "Cache-Control": "no-cache",
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Headers": "*",
                },
                body=sse,
            )
        elif "/v1/orca/teams/team_undo_demo" in url:
            fulfill_json(route, {
                "team": state["orcaTeams"][0],
                "workers": state["orcaWorkers"],
                "messages": state["orcaMessages"],
                "lastSynthesis": state["orcaTeams"][0]["lastSynthesis"],
                "lastSynthesisAtMs": state["orcaTeams"][0]["lastSynthesisAtMs"],
            })
        elif "/v1/orca/teams" in url and req.method == "GET":
            fulfill_json(route, state["orcaTeams"])
        elif "/v1/orca/saved-teams" in url:
            fulfill_json(route, [])
        elif "/v1/local-store/" in url or "/v1/orca/" in url or "/v1/bots" in url:
            # Force clean browser fallback using our seeded localStorage fixture
            route.abort("failed")
        else:
            fulfill_json(route, {})

    def handle_bridge(route: Route) -> None:
        if route.request.method == "OPTIONS":
            fulfill_json(route, {})
            return
        url = route.request.url
        if "/health" in url:
            fulfill_json(route, {"service": "mateone-llm-bridge", "status": "ok", "version": "0.2.0"})
        elif "/v1/models" in url or "/v1/local/models" in url:
            fulfill_json(route, {"data": []})
        else:
            fulfill_json(route, {"providers": []})

    page.route(re.compile(r"^http://127\.0\.0\.1:(?:8082|18082)/"), handle_runtime)
    page.route(re.compile(r"^http://127\.0\.0\.1:(?:8081|18081)/"), handle_bridge)
    page.route(re.compile(r"^http://127\.0\.0\.1:(?:8083|18083)/"), lambda r: fulfill_json(r, {"status": "ok", "devices": []}))
    page.route(re.compile(r"^http://127\.0\.0\.1:(?:8084|18084)/"), lambda r: fulfill_json(r, {"status": "ok", "servers": []}))
    # Ensure window.__MATEONE_LOCAL_PORTS__ never leaks real backend data
    page.route("**/api/v1/**", lambda r: r.abort("failed"))


def seed_browser(page: Page, lang: str, state: dict[str, Any]) -> None:
    payload = json.dumps(state)
    conn = json.dumps({
        "mode": "local",
        "backendUrl": "",
        "localBridgeUrl": "http://127.0.0.1:18081",
        "localRuntimeUrl": "http://127.0.0.1:18082",
        "localRelayUrl": "http://127.0.0.1:18083",
        "localMcpUrl": "http://127.0.0.1:18084",
    })
    page.add_init_script(f"""
      localStorage.setItem('mateone.locale', {json.dumps(lang)});
      localStorage.setItem('mateone.localeUpdatedAt', String(Date.now()));
      localStorage.setItem('mateone.themeMode', 'dark');
      localStorage.setItem('mateone.themeId', 'mateone-dark');
      localStorage.setItem('mateone.connection.v1', {json.dumps(conn)});
      localStorage.setItem('mateone.workspaceRoot', '/Users/dev/workspace/notes-app');
      localStorage.setItem('mateone.workspaceTrustEnabled.v1', 'false');
      localStorage.setItem('mateone.trustedWorkspaces.v1', JSON.stringify([{{ path: '/Users/dev/workspace/notes-app', trustedAtMs: Date.now() }}]));
      localStorage.setItem('mateone.local_workspace.v1', {json.dumps(payload)});
    """)


def enable_arena_mode(page: Page, lang: str) -> None:
    # Always open ComposerModesPopover via the sliders-horizontal icon button and click composer-pk-toggle
    sliders = page.locator("button svg.lucide-sliders-horizontal").first
    if sliders.count() > 0:
        sliders.locator("..").click()
        page.wait_for_timeout(350)
        pk_btn = page.get_by_test_id("composer-pk-toggle")
        if pk_btn.count() > 0:
            pk_btn.click()
            page.wait_for_timeout(500)


def open_seeded_session(page: Page, lang: str) -> None:
    tx = LOCALE_TEXT[lang]
    needle = tx["session_title"][:10]
    row = page.locator("aside button, nav button, [role='button']").filter(has_text=needle).first
    if row.count() > 0:
        row.click()
        page.wait_for_timeout(900)


def open_diff_panel(page: Page, lang: str) -> None:
    tools_label = re_tools(lang)
    tools_btn = page.locator("header button").filter(has_text=tools_label).first
    if tools_btn.count() > 0:
        tools_btn.click()
        page.wait_for_timeout(550)
    else:
        pr = page.locator("header button svg.lucide-panel-right").first
        if pr.count() > 0:
            pr.locator("..").click()
            page.wait_for_timeout(550)
    # Deterministically click the Diff tab (always index 1 of [Files, Diff, Terminal, Monitor] inside the right inspector aside)
    inspector = page.locator("aside").last
    diff_tab = inspector.locator("button").filter(has_text=re.compile(r"Diff|变更|差异|差分|차이")).first
    if diff_tab.count() > 0:
        diff_tab.click()
    else:
        inspector.locator("button").nth(1).click()
    page.wait_for_timeout(1100)


def wait_settled(page: Page, ms: int = 800) -> None:
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(ms)


def capture_locale(browser: Any, lang: str) -> None:
    out_dir = CAPTURE_DIR / lang
    out_dir.mkdir(parents=True, exist_ok=True)
    tx = LOCALE_TEXT[lang]
    state = build_local_fixtures(lang)

    context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
    page = context.new_page()
    install_routes(page, lang, state)
    seed_browser(page, lang, state)

    # 1. Chat + populated session (for Hero frame)
    page.goto(f"{APP_URL}/chat?mode=local", wait_until="domcontentloaded")
    wait_settled(page, 900)
    open_seeded_session(page, lang)
    page.screenshot(path=str(out_dir / "hero_workspace.png"))

    # 2. Chat + Git Diff inspector open
    try:
        open_diff_panel(page, lang)
    except Exception:
        pass
    page.screenshot(path=str(out_dir / "diff.png"))

    # 3. Arena side-by-side populated comparison
    page.goto(f"{APP_URL}/chat?mode=local", wait_until="domcontentloaded")
    wait_settled(page, 900)
    try:
        enable_arena_mode(page, lang)
        ta = page.locator("textarea").first
        ta.fill(tx["arena_q"])
        page.wait_for_timeout(200)
        ta.press("Enter")
        page.wait_for_timeout(2900)
    except Exception as exc:
        print(f"[{lang}] Arena interact warn: {exc}", file=sys.stderr)
    page.screenshot(path=str(out_dir / "arena.png"))

    # 4. Agent Team (Orca)
    page.goto(f"{APP_URL}/orca?mode=local", wait_until="domcontentloaded")
    wait_settled(page, 1000)
    page.screenshot(path=str(out_dir / "team.png"))

    # 5. Workflow DAG + Human Gate
    page.goto(f"{APP_URL}/workflows?mode=local", wait_until="domcontentloaded")
    wait_settled(page, 1000)
    page.screenshot(path=str(out_dir / "approval.png"))

    context.close()
    print(f"Captured 5 real UI views for {lang} -> {out_dir}")


def re_tools(lang: str) -> str:
    return {
        "en": "Workspace Tools",
        "zh-CN": "代码与终端",
        "ja": "ツール",
        "es": "Herramientas",
        "ko": "도구",
    }.get(lang, "Workspace Tools")


def record_demo_clips(browser: Any) -> None:
    """Record crisp PNG frame sequences via Playwright and stitch with system ffmpeg."""
    import subprocess

    VIDEO_DIR.mkdir(parents=True, exist_ok=True)
    lang = "en"
    tx = LOCALE_TEXT[lang]
    state = build_local_fixtures(lang)

    clips = [
        ("01_arena", "/chat?mode=local"),
        ("02_team", "/orca?mode=local"),
        ("03_diff", "/chat?mode=local&sessionId=sess_undo_demo"),
        ("04_workflow", "/workflows?mode=local"),
    ]

    for name, route_path in clips:
        frames_dir = VIDEO_DIR / f"{name}_frames"
        frames_dir.mkdir(parents=True, exist_ok=True)
        for old in frames_dir.glob("*.png"):
            old.unlink()

        ctx = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
        page = ctx.new_page()
        install_routes(page, lang, state)
        seed_browser(page, lang, state)
        page.goto(f"{APP_URL}{route_path}", wait_until="domcontentloaded")
        wait_settled(page, 900)

        frame_idx = 0

        def snap(repeat: int = 1, wait_ms: int = 100) -> None:
            nonlocal frame_idx
            data = page.screenshot()
            for _ in range(repeat):
                (frames_dir / f"f_{frame_idx:04d}.png").write_bytes(data)
                frame_idx += 1
            if wait_ms > 0:
                page.wait_for_timeout(wait_ms)

        if name == "01_arena":
            snap(5, 150)
            enable_arena_mode(page, lang)
            snap(6, 150)
            ta = page.locator("textarea").first
            ta.click()
            snippet = tx["arena_q"]
            for step in range(0, len(snippet), 14):
                ta.fill(snippet[: step + 14])
                snap(2, 60)
            ta.press("Enter")
            for _ in range(18):
                snap(2, 120)
        elif name == "02_team":
            snap(10, 120)
            page.mouse.move(760, 310, steps=10)
            snap(10, 120)
            page.mouse.wheel(0, 260)
            for _ in range(14):
                snap(2, 100)
        elif name == "03_diff":
            open_seeded_session(page, lang)
            snap(10, 120)
            open_diff_panel(page, lang)
            for _ in range(18):
                snap(2, 100)
            page.mouse.wheel(0, 180)
            for _ in range(12):
                snap(2, 100)
        elif name == "04_workflow":
            snap(12, 120)
            approve = page.locator("button").filter(has_text="Approve").first
            if approve.count() > 0:
                approve.hover()
            snap(24, 120)

        ctx.close()
        target = VIDEO_DIR / f"{name}.mp4"
        subprocess.run(
            [
                "ffmpeg", "-y", "-framerate", "10",
                "-i", str(frames_dir / "f_%04d.png"),
                "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
                str(target),
            ],
            check=True,
        )
        print(f"Recorded clip {name} ({frame_idx} frames) -> {target}")


def main() -> None:
    CAPTURE_DIR.mkdir(parents=True, exist_ok=True)
    args = set(sys.argv[1:])
    langs = [l for l in LANGUAGES if l in args] or list(LANGUAGES)
    do_video = "--no-video" not in args

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel="chrome")
        for lang in langs:
            capture_locale(browser, lang)
        if do_video:
            record_demo_clips(browser)
        browser.close()


if __name__ == "__main__":
    main()
