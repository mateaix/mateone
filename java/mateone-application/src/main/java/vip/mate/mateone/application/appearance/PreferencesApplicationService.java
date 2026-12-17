package vip.mate.mateone.application.appearance;

import vip.mate.mateone.domain.appearance.AppearancePreference;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.modelaccess.AuxiliaryModelSettings;
import vip.mate.mateone.domain.session.AgentSession;
import vip.mate.mateone.domain.session.AgentSessionRepository;
import vip.mate.mateone.domain.shared.ContextWindowBudget;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;

public class PreferencesApplicationService {

    public record UpdatePreferencesCommand(
            String titleModel,
            String compactionModel,
            String memoryModel,
            String utilityModel,
            String region,
            Double contextCompactThresholdPct
    ) {
    }

    public record WorkspacePreferencesView(
            String accountId,
            String region,
            ContextWindowBudget.RegionEndpoint activeEndpoint,
            AuxiliaryModelSettings auxiliaryModels,
            long updatedAt
    ) {
    }

    public record ContextBudgetEvaluation(
            String sessionId,
            long usedTokens,
            long limitTokens,
            long remainingTokens,
            double utilizationPct,
            double thresholdPct,
            boolean shouldCompact
    ) {
    }

    private final AccountRepository accountRepo;
    private final AppearancePreferenceRepository appearanceRepo;
    private final AgentSessionRepository sessionRepo;

    public PreferencesApplicationService(
            AccountRepository accountRepo,
            AppearancePreferenceRepository appearanceRepo,
            AgentSessionRepository sessionRepo
    ) {
        this.accountRepo = accountRepo;
        this.appearanceRepo = appearanceRepo;
        this.sessionRepo = sessionRepo;
    }

    public List<ContextWindowBudget.RegionEndpoint> listRegions() {
        return ContextWindowBudget.regionDirectory();
    }

    public WorkspacePreferencesView getWorkspacePreferences(String accountId) {
        Account account = accountRepo.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        long now = Instant.now().toEpochMilli();
        AppearancePreference pref = appearanceRepo.findByAccountId(accountId)
                .orElseGet(() -> AppearancePreference.defaults(accountId, now));
        AuxiliaryModelSettings aux = AuxiliaryModelSettings.fromJson(pref.customTokensJson(), account.region());
        ContextWindowBudget.RegionEndpoint endpoint = ContextWindowBudget.resolveRegion(aux.region());
        return new WorkspacePreferencesView(accountId, endpoint.id(), endpoint, aux, pref.updatedAt());
    }

    public WorkspacePreferencesView updateWorkspacePreferences(String accountId, UpdatePreferencesCommand cmd) {
        Account account = accountRepo.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        long now = Instant.now().toEpochMilli();
        AppearancePreference currentPref = appearanceRepo.findByAccountId(accountId)
                .orElseGet(() -> AppearancePreference.defaults(accountId, now));
        AuxiliaryModelSettings cur = AuxiliaryModelSettings.fromJson(currentPref.customTokensJson(), account.region());

        String region = (cmd != null && cmd.region() != null && !cmd.region().isBlank())
                ? ContextWindowBudget.resolveRegion(cmd.region()).id()
                : cur.region();
        double threshold = (cmd != null && cmd.contextCompactThresholdPct() != null)
                ? Math.max(20.0, Math.min(99.0, cmd.contextCompactThresholdPct()))
                : cur.contextCompactThresholdPct();

        AuxiliaryModelSettings next = new AuxiliaryModelSettings(
                pick(cmd != null ? cmd.titleModel() : null, cur.titleModel()),
                pick(cmd != null ? cmd.compactionModel() : null, cur.compactionModel()),
                pick(cmd != null ? cmd.memoryModel() : null, cur.memoryModel()),
                pick(cmd != null ? cmd.utilityModel() : null, cur.utilityModel()),
                region,
                threshold
        );

        AppearancePreference savedPref = appearanceRepo.save(new AppearancePreference(
                accountId,
                currentPref.locale(),
                currentPref.themeMode(),
                currentPref.themeId(),
                next.toJson(),
                now
        ));

        if (!region.equals(account.region())) {
            accountRepo.save(new Account(
                    account.id(), account.username(), account.email(), account.passwordHash(),
                    account.displayName(), region, account.locale(), account.themeMode(),
                    account.themeId(), account.skipLoginLocal(), account.status(), account.role(),
                    account.createdAt(), now
            ));
        }

        ContextWindowBudget.RegionEndpoint endpoint = ContextWindowBudget.resolveRegion(region);
        return new WorkspacePreferencesView(accountId, endpoint.id(), endpoint, next, savedPref.updatedAt());
    }

    public ContextBudgetEvaluation evaluateContextBudget(
            String accountId,
            String sessionId,
            long usedTokens,
            long limitTokens
    ) {
        WorkspacePreferencesView prefs = getWorkspacePreferences(accountId);
        double threshold = prefs.auxiliaryModels().contextCompactThresholdPct();
        long safeUsed = Math.max(0L, usedTokens);
        long safeLimit = limitTokens > 0 ? limitTokens : 200_000L;

        if (sessionId != null && !sessionId.isBlank()) {
            sessionRepo.findByIdAndAccountId(sessionId.trim(), accountId).ifPresent(s -> {
                long now = Instant.now().toEpochMilli();
                sessionRepo.save(new AgentSession(
                        s.id(), s.accountId(), s.deviceId(), s.title(), s.harnessKind(),
                        s.modelId(), s.providerId(), s.workingDir(), s.projectDir(), s.worktreePath(),
                        s.status(), s.source(), s.companionBotId(), s.pinnedAt(),
                        s.snoozedUntil(), s.snoozedAt(), s.userSendAt(), s.lastActivityAt(), s.inboxHandledAt(),
                        s.imInboxBound(), s.waitingForInput(), s.unread(), s.running(),
                        s.quietRun(), s.following(), s.projectMuted(), s.turnInboxPolicy(),
                        safeUsed, safeLimit, s.metadataJson(), s.createdAt(), now
                ));
            });
        }

        ContextWindowBudget budget = new ContextWindowBudget(safeUsed, safeLimit);
        return new ContextBudgetEvaluation(
                sessionId,
                safeUsed,
                safeLimit,
                budget.remainingTokens(),
                Math.round(budget.utilizationPct() * 100.0) / 100.0,
                threshold,
                budget.shouldCompact(threshold)
        );
    }

    private static String pick(String candidate, String fallback) {
        return (candidate != null && !candidate.isBlank()) ? candidate.trim() : fallback;
    }
}
