package vip.mate.mateone.domain;

import org.junit.jupiter.api.Test;
import vip.mate.mateone.domain.automation.ConcurrencySlotManager;
import vip.mate.mateone.domain.automation.CronEvaluator;
import vip.mate.mateone.domain.automation.RoutineEventAdmission;
import vip.mate.mateone.domain.automation.ScriptCapabilityPolicy;
import vip.mate.mateone.domain.im.ImMessageChunker;
import vip.mate.mateone.domain.memory.HybridMemoryRanker;
import vip.mate.mateone.domain.memory.MemoryEntry;
import vip.mate.mateone.domain.modelaccess.SubscriptionAccount;
import vip.mate.mateone.domain.modelaccess.SubscriptionPoolSelector;
import vip.mate.mateone.domain.orca.OrcaWorkerAttention;
import vip.mate.mateone.domain.pr.GithubObservation;
import vip.mate.mateone.domain.pr.PrActionEvaluator;
import vip.mate.mateone.domain.pr.SessionPrRef;
import vip.mate.mateone.domain.session.LiveTaskPriority;
import vip.mate.mateone.domain.session.TaskInboxSection;
import vip.mate.mateone.domain.shared.I18nCatalog;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeCatalog;
import vip.mate.mateone.domain.shared.ThemeMode;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class DomainCoreTest {

    @Test
    void i18nEnglishPrimaryAndThemeResolution() {
        assertEquals(LocaleCode.EN, LocaleCode.fromAcceptLanguage("fr-FR;q=0.9"));
        assertEquals(LocaleCode.ZH_CN, LocaleCode.fromAcceptLanguage("zh-CN,en;q=0.8"));
        assertEquals(LocaleCode.KO, LocaleCode.fromAcceptLanguage("ko-KR,ko;q=0.9,en;q=0.8"));
        assertEquals(LocaleCode.KO, LocaleCode.fromCode("ko"));
        assertEquals("Welcome back, Mate",
                I18nCatalog.translate(LocaleCode.EN, "auth.welcome", Map.of("name", "Mate")));
        assertEquals("다시 오신 것을 환영합니다, Mate님",
                I18nCatalog.translate(LocaleCode.KO, "auth.welcome", Map.of("name", "Mate")));

        var oled = ThemeCatalog.resolve("mateone-midnight-oled", ThemeMode.DARK, "light");
        assertEquals("dark", oled.appearance());
        assertEquals("#000000", oled.tokens().bgCanvas());
        assertTrue(ThemeCatalog.toCssVariables(oled).contains("--mo-bg-canvas: #000000;"));
    }

    @Test
    void inboxPriorityAndSnoozeContract() {
        var cleared = new LiveTaskPriority.TaskInboxState(
                null, "active", "2026-12-13T00:00:00Z", "2026-12-12T10:00:00Z",
                "2026-12-12T11:00:00Z", null, null, false);
        assertNull(LiveTaskPriority.taskSnoozeUntil(cleared));
        assertEquals(TaskInboxSection.INBOX,
                LiveTaskPriority.taskInboxSection(cleared, LiveTaskPriority.TaskInboxSignals.none(), 1_797_000_000_000L));
    }

    @Test
    void subscriptionPoolSkipsCooldownAndZeroQuota() {
        long now = 10_000L;
        var cooled = new SubscriptionAccount("s1", "a1", "anthropic", "Main", "enc", "max", 90, now + 5000, 1, true, 1, 1);
        var exhausted = new SubscriptionAccount("s2", "a1", "anthropic", "Empty", "enc", "pro", 0, 0, 2, true, 2, 2);
        var healthy = new SubscriptionAccount("s3", "a1", "anthropic", "Backup", "enc", "pro", 75, 0, 5, true, 3, 3);

        var picked = SubscriptionPoolSelector.selectBest(List.of(cooled, exhausted, healthy), "anthropic", now);
        assertTrue(picked.isPresent());
        assertEquals("s3", picked.get().id());
    }

    @Test
    void orcaWorkerAttentionFollowsSingleSourceOfTruth() {
        assertTrue(OrcaWorkerAttention.needsAttention("done", 1000L, null, "Completed refactor"));
        assertFalse(OrcaWorkerAttention.needsAttention("done", 1000L, 1000L, "Completed refactor"));
        assertTrue(OrcaWorkerAttention.needsAttention("done", 2000L, 1000L, "Follow-up finding"));
        assertTrue(OrcaWorkerAttention.needsAttention("error", 3000L, 2000L, null));
        assertTrue(OrcaWorkerAttention.needsAttention("blocked", 3000L, 2000L, ""));
        assertFalse(OrcaWorkerAttention.needsAttention("error", 3000L, 3000L, null));
        assertFalse(OrcaWorkerAttention.needsAttention("running", 1000L, null, "  "));
    }

    @Test
    void prActionEvaluatorDetectsConflictCiFailureReviewAndReadyStates() {
        var blockedPr = new SessionPrRef("pr1", "s1", "github", "mate/one", 1L, "https://github.com/mate/one/pull/1", "open", "failure", Boolean.FALSE, 100L);
        var reviewObs = new GithubObservation("o1", "pr1", "review_comment", "{}", false, 100L);
        var planBlocked = PrActionEvaluator.evaluate(blockedPr, List.of(reviewObs));
        assertTrue(planBlocked.requiresAgentWakeup());
        assertEquals("high", planBlocked.priority());
        assertEquals(List.of("RESOLVE_MERGE_CONFLICT", "FIX_CI_FAILURE", "ADDRESS_REVIEW_COMMENTS"), planBlocked.actions());

        var greenPr = new SessionPrRef("pr1", "s1", "github", "mate/one", 1L, "https://github.com/mate/one/pull/1", "open", "success", Boolean.TRUE, 200L);
        var resolvedObs = new GithubObservation("o1", "pr1", "review_comment", "{}", true, 100L);
        var planReady = PrActionEvaluator.evaluate(greenPr, List.of(resolvedObs));
        assertFalse(planReady.requiresAgentWakeup());
        assertEquals("low", planReady.priority());
        assertEquals(List.of("READY_TO_MERGE"), planReady.actions());
    }

    @Test
    void cronEvaluatorCalculatesNextRunAndSlotManagerCapsConcurrency() {
        assertTrue(CronEvaluator.isValid("*/15 9-17 * * 1-5"));
        assertFalse(CronEvaluator.isValid("not-a-cron"));

        // 2026-12-14T10:02:30Z (Monday) -> next 15-min slot is 10:15:00Z
        long base = java.time.Instant.parse("2026-12-14T10:02:30Z").toEpochMilli();
        long next = CronEvaluator.nextRunEpochMillis("*/15 * * * *", base);
        assertEquals(java.time.Instant.parse("2026-12-14T10:15:00Z").toEpochMilli(), next);

        var slots = new ConcurrencySlotManager(2);
        assertTrue(slots.tryAcquire("sch_1", "run_1"));
        assertTrue(slots.tryAcquire("sch_1", "run_2"));
        assertFalse(slots.tryAcquire("sch_2", "run_3"));
        assertEquals(2, slots.activeCount());
        assertEquals(2, slots.activeCountForSchedule("sch_1"));
        slots.release("run_1");
        assertTrue(slots.tryAcquire("sch_2", "run_3"));
        assertEquals(2, slots.activeCount());
    }

    @Test
    void scriptCapabilityPolicyEnforcesAllowlist() {
        var ok = ScriptCapabilityPolicy.evaluate(List.of("github.read", "sessions.dispatch"));
        assertTrue(ok.allowed());
        assertEquals(2, ok.granted().size());

        var blocked = ScriptCapabilityPolicy.evaluate(List.of("github.read", "shell.root"));
        assertFalse(blocked.allowed());
        assertEquals(List.of("github.read"), blocked.granted());
        assertEquals(List.of("shell.root"), blocked.denied());
    }

    @Test
    void hybridMemoryRankerPrefersSemanticAndKeywordMatches() {
        var relevant = new MemoryEntry("m1", "a1", "project", "p1", "Flyway Migration Rule", "Never mutate V1 init migration SQL", "[\"sql\",\"flyway\"]", 8, null, 1L, 1L);
        var unrelated = new MemoryEntry("m2", "a1", "project", "p1", "Dark Theme Palette", "OLED background hex colors", "[\"ui\"]", 9, null, 1L, 1L);
        var ranked = HybridMemoryRanker.rank("flyway migration sql", List.of(unrelated, relevant), 5);
        assertEquals(2, ranked.size());
        assertEquals("m1", ranked.get(0).entry().id());
        assertTrue(ranked.get(0).score() > ranked.get(1).score());
    }

    @Test
    void routineEventAdmissionEnforcesTrustConsentAndCooldown() {
        var untrusted = RoutineEventAdmission.evaluate(new RoutineEventAdmission.AdmissionRequest(
                "ws1", "git.push", false, true, 10_000L, null, 5_000L
        ));
        assertFalse(untrusted.admitted());

        var noConsent = RoutineEventAdmission.evaluate(new RoutineEventAdmission.AdmissionRequest(
                "ws1", "git.push", true, false, 10_000L, null, 5_000L
        ));
        assertFalse(noConsent.admitted());

        var cooldown = RoutineEventAdmission.evaluate(new RoutineEventAdmission.AdmissionRequest(
                "ws1", "git.push", true, true, 10_000L, 8_000L, 5_000L
        ));
        assertFalse(cooldown.admitted());

        var admitted = RoutineEventAdmission.evaluate(new RoutineEventAdmission.AdmissionRequest(
                "ws1", "git.push", true, true, 15_000L, 8_000L, 5_000L
        ));
        assertTrue(admitted.admitted());
    }

    @Test
    void imMessageChunkerSplitsAtNewlinesWithinPlatformCap() {
        assertEquals(2000, ImMessageChunker.defaultMaxCharsForPlatform("discord"));
        assertEquals(4096, ImMessageChunker.defaultMaxCharsForPlatform("telegram"));
        var chunks = ImMessageChunker.chunk("Alpha beta gamma\nDelta epsilon zeta eta theta", 20);
        assertTrue(chunks.size() >= 2);
        assertTrue(chunks.stream().allMatch(c -> c.length() <= 20));
    }

    @Test
    void voicePricingAndRefinementGuardWork() {
        var breakdown = vip.mate.mateone.domain.shared.VoicePricingCalculator.estimate(
                new vip.mate.mateone.domain.shared.VoicePricingCalculator.VoiceUsage(
                        "gpt-4o-realtime", 60.0, 30.0, 1000L, 500L
                )
        );
        assertEquals(0.06, breakdown.audioInputUsd(), 1e-6);
        assertEquals(0.12, breakdown.audioOutputUsd(), 1e-6);
        assertTrue(breakdown.totalUsd() > 0.19);

        var rejected = vip.mate.mateone.domain.shared.VoicePricingCalculator.refineGuard(
                "open the dashboard and show weekly usage chart", "ok"
        );
        assertFalse(rejected.accepted());
        assertEquals("open the dashboard and show weekly usage chart", rejected.finalText());

        var accepted = vip.mate.mateone.domain.shared.VoicePricingCalculator.refineGuard(
                "open weekly usage chart", "Open weekly usage chart."
        );
        assertTrue(accepted.accepted());
    }

    @Test
    void rbacGuardEnforcesRolesAndScopes() {
        assertTrue(vip.mate.mateone.domain.identity.RbacGuard.checkPermission(
                "OWNER", vip.mate.mateone.domain.identity.WorkspaceRole.Permission.TENANT_ADMIN
        ));
        assertFalse(vip.mate.mateone.domain.identity.RbacGuard.checkPermission(
                "VIEWER", vip.mate.mateone.domain.identity.WorkspaceRole.Permission.WORKFLOW_WRITE
        ));
        assertTrue(vip.mate.mateone.domain.identity.RbacGuard.checkScope(
                "[\"sessions:*\",\"memory:read\"]", "sessions:write"
        ));
        assertFalse(vip.mate.mateone.domain.identity.RbacGuard.checkScope(
                "[\"memory:read\"]", "workflows:write"
        ));
    }

    @Test
    void tokenBucketRateLimiterEnforcesCapAndRefills() {
        var limiter = new vip.mate.mateone.domain.security.TokenBucketRateLimiter(2.0, 1.0);
        assertEquals(1L, limiter.tryConsume("t1:u1", 0L));
        assertEquals(0L, limiter.tryConsume("t1:u1", 0L));
        assertEquals(-1L, limiter.tryConsume("t1:u1", 0L));
        // After 1 second -> 1 token refilled
        assertEquals(0L, limiter.tryConsume("t1:u1", 1_000_000_000L));
    }

    @Test
    void dagValidatorBuildsParallelWavesAndRejectsCycles() {
        var nodes = java.util.List.of(
                new vip.mate.mateone.domain.workflow.WorkflowNode("start", "Plan", "FAN_OUT", "{}", 1),
                new vip.mate.mateone.domain.workflow.WorkflowNode("a", "Audit Rust", "AGENT", "{}", 1),
                new vip.mate.mateone.domain.workflow.WorkflowNode("b", "Audit Java", "AGENT", "{}", 1),
                new vip.mate.mateone.domain.workflow.WorkflowNode("join", "Merge Report", "MERGE", "{}", 1)
        );
        var edges = java.util.List.of(
                new vip.mate.mateone.domain.workflow.WorkflowEdge("start", "a", null),
                new vip.mate.mateone.domain.workflow.WorkflowEdge("start", "b", null),
                new vip.mate.mateone.domain.workflow.WorkflowEdge("a", "join", null),
                new vip.mate.mateone.domain.workflow.WorkflowEdge("b", "join", null)
        );
        var waves = vip.mate.mateone.domain.workflow.DagValidator.validateAndComputeWaves(nodes, edges);
        assertEquals(3, waves.size());
        assertEquals(java.util.List.of("start"), waves.get(0));
        assertEquals(java.util.List.of("a", "b"), waves.get(1));
        assertEquals(java.util.List.of("join"), waves.get(2));

        var cyclicEdges = java.util.List.of(
                new vip.mate.mateone.domain.workflow.WorkflowEdge("start", "a", null),
                new vip.mate.mateone.domain.workflow.WorkflowEdge("a", "start", null)
        );
        assertThrows(
                vip.mate.mateone.domain.shared.DomainException.class,
                () -> vip.mate.mateone.domain.workflow.DagValidator.validateAndComputeWaves(nodes, cyclicEdges)
        );
    }

    @Test
    void i18nResourceBundlesHaveFullKeyParityAndParameterizedTranslation() {
        var englishKeys = I18nCatalog.bundle(LocaleCode.EN).keySet();
        assertTrue(englishKeys.size() >= 25);
        for (LocaleCode loc : LocaleCode.supported()) {
            var bundle = I18nCatalog.bundle(loc);
            assertEquals(englishKeys, bundle.keySet(), "Key parity mismatch for " + loc.code());
            for (var entry : bundle.entrySet()) {
                assertFalse(entry.getValue().isBlank(), "Blank i18n value for " + loc.code() + ":" + entry.getKey());
            }
            String guidance = I18nCatalog.translate(loc, "session.cloud_unconfigured", Map.of("model", "gpt-6.3"));
            assertTrue(guidance.contains("gpt-6.3"), "Expected model interpolation for " + loc.code());
            assertFalse(guidance.equals("session.cloud_unconfigured"));
        }
        var domainEx = new vip.mate.mateone.domain.shared.DomainException(
                vip.mate.mateone.domain.shared.ErrorCode.NOT_FOUND,
                "error.session.not_found",
                Map.of("sessionId", "sess_99"),
                "Session missing"
        );
        assertEquals(
                "Session sess_99 was not found",
                I18nCatalog.translate(LocaleCode.EN, domainEx.i18nKey(), domainEx.params())
        );
    }
}
