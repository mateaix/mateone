package vip.mate.mateone.application.modelaccess;

import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.modelaccess.AccountWallet;
import vip.mate.mateone.domain.modelaccess.BillingRepository;
import vip.mate.mateone.domain.modelaccess.CreditLedgerEntry;
import vip.mate.mateone.domain.modelaccess.DailyModelUsage;
import vip.mate.mateone.domain.modelaccess.DailyModelUsageRepository;
import vip.mate.mateone.domain.modelaccess.ManagedCloudModel;
import vip.mate.mateone.domain.modelaccess.ModelPricingCalculator;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

public class SaasBillingApplicationService {

    public static final String CLOUD_PROVIDER_ID = "mateone-cloud";

    public record ManagedCloudModelView(
            String id,
            String modelId,
            String displayName,
            String vendor,
            String protocolType,
            String upstreamBaseUrl,
            boolean configured,
            long inputCostPerMtokMicros,
            long outputCostPerMtokMicros,
            int contextWindow,
            boolean supportsThinking,
            boolean supportsVision,
            boolean enabled,
            int sortOrder
    ) {
    }

    public record UpsertManagedModelCommand(
            String id,
            String modelId,
            String displayName,
            String vendor,
            String protocolType,
            String upstreamBaseUrl,
            String apiKey,
            long inputCostPerMtokMicros,
            long outputCostPerMtokMicros,
            int contextWindow,
            boolean supportsThinking,
            boolean supportsVision,
            boolean enabled,
            int sortOrder
    ) {
    }

    public record ResolvedManagedUpstream(
            String modelId,
            String protocolType,
            String baseUrl,
            String apiKey,
            boolean configured,
            long inputCostPerMtokMicros,
            long outputCostPerMtokMicros
    ) {
    }

    public record DebitOutcome(
            long costUsdMicros,
            long balanceAfterMicros
    ) {
    }

    private final BillingRepository billingRepo;
    private final DailyModelUsageRepository usageRepo;
    private final SecretVaultPort secretVault;
    private final long defaultDemoGrantMicros;

    public SaasBillingApplicationService(
            BillingRepository billingRepo,
            DailyModelUsageRepository usageRepo,
            SecretVaultPort secretVault,
            long defaultDemoGrantMicros
    ) {
        this.billingRepo = billingRepo;
        this.usageRepo = usageRepo;
        this.secretVault = secretVault;
        this.defaultDemoGrantMicros = Math.max(0L, defaultDemoGrantMicros);
    }

    public AccountWallet getOrCreateWallet(String accountId) {
        return billingRepo.findWalletByAccountId(accountId)
                .orElseGet(() -> provisionStarterWallet(accountId));
    }

    private AccountWallet provisionStarterWallet(String accountId) {
        long now = Instant.now().toEpochMilli();
        AccountWallet wallet = new AccountWallet(
                accountId,
                "starter",
                defaultDemoGrantMicros,
                defaultDemoGrantMicros,
                0L,
                0L,
                now
        );
        billingRepo.saveWallet(wallet);
        if (defaultDemoGrantMicros > 0L) {
            billingRepo.saveLedgerEntry(new CreditLedgerEntry(
                    "led_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                    accountId,
                    "grant",
                    defaultDemoGrantMicros,
                    defaultDemoGrantMicros,
                    CLOUD_PROVIDER_ID,
                    null,
                    0L,
                    0L,
                    "Starter SaaS trial credit grant",
                    now
            ));
        }
        return wallet;
    }

    public AccountWallet rechargeCredits(
            String accountId,
            long amountUsdMicros,
            String planTier,
            String note
    ) {
        if (amountUsdMicros <= 0L || amountUsdMicros > 1_000_000_000L) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.billing.invalid_recharge_amount",
                    "Recharge amountUsdMicros must be between 1 and 1,000,000,000"
            );
        }
        AccountWallet current = getOrCreateWallet(accountId);
        long now = Instant.now().toEpochMilli();
        long nextBalance = current.balanceUsdMicros() + amountUsdMicros;
        String nextTier = (planTier != null && !planTier.isBlank())
                ? planTier.trim().toLowerCase()
                : (nextBalance >= 20_000_000L && "starter".equalsIgnoreCase(current.planTier()) ? "pro" : current.planTier());
        AccountWallet updated = new AccountWallet(
                accountId,
                nextTier,
                nextBalance,
                current.monthlyGrantUsdMicros(),
                current.totalSpentUsdMicros(),
                current.totalRechargedUsdMicros() + amountUsdMicros,
                now
        );
        billingRepo.saveWallet(updated);
        String desc = (note != null && !note.isBlank()) ? note.trim() : "Credit top-up";
        billingRepo.saveLedgerEntry(new CreditLedgerEntry(
                "led_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                accountId,
                "recharge",
                amountUsdMicros,
                nextBalance,
                CLOUD_PROVIDER_ID,
                null,
                0L,
                0L,
                desc,
                now
        ));
        return updated;
    }

    public List<CreditLedgerEntry> listLedger(String accountId, int limit) {
        getOrCreateWallet(accountId);
        int clamped = Math.max(1, Math.min(100, limit));
        return billingRepo.findLedgerByAccountId(accountId, clamped);
    }

    public List<ManagedCloudModelView> listManagedModels(boolean includeDisabled) {
        return billingRepo.findAllManagedModels().stream()
                .filter(m -> includeDisabled || m.enabled())
                .sorted(Comparator.comparingInt(ManagedCloudModel::sortOrder)
                        .thenComparing(ManagedCloudModel::modelId))
                .map(SaasBillingApplicationService::toView)
                .toList();
    }

    public ManagedCloudModelView upsertManagedModel(UpsertManagedModelCommand cmd) {
        if (cmd == null || cmd.modelId() == null || cmd.modelId().isBlank()
                || cmd.upstreamBaseUrl() == null || cmd.upstreamBaseUrl().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.billing.model_upstream_required",
                    "modelId and upstreamBaseUrl are required"
            );
        }
        String normalizedModelId = cmd.modelId().trim();
        ManagedCloudModel existing = null;
        if (cmd.id() != null && !cmd.id().isBlank()) {
            existing = billingRepo.findManagedModelById(cmd.id().trim()).orElse(null);
        }
        if (existing == null) {
            existing = billingRepo.findManagedModelByModelId(normalizedModelId).orElse(null);
        }

        long now = Instant.now().toEpochMilli();
        String encrypted = (cmd.apiKey() != null && !cmd.apiKey().isBlank())
                ? secretVault.encrypt(cmd.apiKey().trim())
                : (existing != null ? existing.apiKeyEncrypted() : "");

        String id = existing != null
                ? existing.id()
                : "mcm_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String displayName = (cmd.displayName() != null && !cmd.displayName().isBlank())
                ? cmd.displayName().trim()
                : normalizedModelId;
        String vendor = (cmd.vendor() != null && !cmd.vendor().isBlank())
                ? cmd.vendor().trim().toLowerCase()
                : inferVendor(normalizedModelId);
        String protocol = (cmd.protocolType() != null && !cmd.protocolType().isBlank())
                ? cmd.protocolType().trim()
                : "openai-chat";
        int ctx = cmd.contextWindow() > 0 ? cmd.contextWindow() : 128_000;
        long createdAt = existing != null ? existing.createdAt() : now;

        ManagedCloudModel entity = new ManagedCloudModel(
                id,
                normalizedModelId,
                displayName,
                vendor,
                protocol,
                cmd.upstreamBaseUrl().trim(),
                encrypted,
                Math.max(0L, cmd.inputCostPerMtokMicros()),
                Math.max(0L, cmd.outputCostPerMtokMicros()),
                ctx,
                cmd.supportsThinking(),
                cmd.supportsVision(),
                cmd.enabled(),
                cmd.sortOrder(),
                createdAt,
                now
        );
        return toView(billingRepo.saveManagedModel(entity));
    }

    public void deleteManagedModel(String id) {
        billingRepo.deleteManagedModelById(id);
    }

    public void requireSufficientBalance(String accountId) {
        AccountWallet wallet = getOrCreateWallet(accountId);
        if (wallet.balanceUsdMicros() <= 0L) {
            throw new DomainException(
                    ErrorCode.FORBIDDEN,
                    "INSUFFICIENT_CREDITS",
                    "Insufficient MateOne AI Cloud credits. Please recharge or switch to a local model / CLI."
            );
        }
    }

    public ResolvedManagedUpstream resolveManagedModelForInvocation(String requestedModelId) {
        List<ManagedCloudModel> enabledModels = billingRepo.findAllManagedModels().stream()
                .filter(ManagedCloudModel::enabled)
                .sorted(Comparator.comparingInt(ManagedCloudModel::sortOrder))
                .toList();
        if (enabledModels.isEmpty()) {
            throw new DomainException(
                    ErrorCode.NOT_FOUND,
                    "error.billing.no_cloud_models",
                    "No managed cloud models are currently enabled on Boot"
            );
        }
        ManagedCloudModel chosen = null;
        if (requestedModelId != null && !requestedModelId.isBlank()) {
            String target = requestedModelId.trim();
            chosen = enabledModels.stream()
                    .filter(m -> m.modelId().equalsIgnoreCase(target))
                    .findFirst()
                    .orElse(null);
        }
        if (chosen == null) {
            chosen = enabledModels.stream()
                    .filter(m -> m.apiKeyEncrypted() != null && !m.apiKeyEncrypted().isBlank())
                    .findFirst()
                    .orElse(enabledModels.get(0));
        }

        String decryptedKey = "";
        boolean configured = chosen.apiKeyEncrypted() != null && !chosen.apiKeyEncrypted().isBlank();
        if (configured) {
            decryptedKey = secretVault.decrypt(chosen.apiKeyEncrypted());
            configured = decryptedKey != null && !decryptedKey.isBlank();
        }
        return new ResolvedManagedUpstream(
                chosen.modelId(),
                chosen.protocolType(),
                chosen.upstreamBaseUrl(),
                decryptedKey != null ? decryptedKey : "",
                configured,
                chosen.inputCostPerMtokMicros(),
                chosen.outputCostPerMtokMicros()
        );
    }

    public DebitOutcome recordCloudUsageAndDebit(
            String accountId,
            String modelId,
            String harnessKind,
            long inputTokens,
            long outputTokens,
            long inputCostPerMtokMicros,
            long outputCostPerMtokMicros
    ) {
        AccountWallet wallet = getOrCreateWallet(accountId);
        long cost = ModelPricingCalculator.computeCostUsdMicros(
                inputTokens, outputTokens, inputCostPerMtokMicros, outputCostPerMtokMicros
        );
        long now = Instant.now().toEpochMilli();
        long nextBalance = Math.max(0L, wallet.balanceUsdMicros() - cost);
        AccountWallet updated = new AccountWallet(
                accountId,
                wallet.planTier(),
                nextBalance,
                wallet.monthlyGrantUsdMicros(),
                wallet.totalSpentUsdMicros() + cost,
                wallet.totalRechargedUsdMicros(),
                now
        );
        billingRepo.saveWallet(updated);

        billingRepo.saveLedgerEntry(new CreditLedgerEntry(
                "led_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                accountId,
                "usage_debit",
                -cost,
                nextBalance,
                CLOUD_PROVIDER_ID,
                modelId,
                Math.max(0L, inputTokens),
                Math.max(0L, outputTokens),
                "Cloud model usage: " + modelId,
                now
        ));

        String today = LocalDate.now(ZoneOffset.UTC).toString();
        String effectiveHarness = (harnessKind == null || harnessKind.isBlank()) ? "native" : harnessKind.trim();
        String effectiveModel = (modelId == null || modelId.isBlank()) ? "unknown" : modelId.trim();
        DailyModelUsage existingUsage = usageRepo.findBucket(
                accountId, today, CLOUD_PROVIDER_ID, effectiveModel, effectiveHarness
        ).orElse(null);

        DailyModelUsage nextUsage = existingUsage == null
                ? new DailyModelUsage(
                "use_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                accountId,
                today,
                CLOUD_PROVIDER_ID,
                effectiveModel,
                effectiveHarness,
                Math.max(0L, inputTokens),
                Math.max(0L, outputTokens),
                0L,
                0L,
                cost,
                1L
        )
                : new DailyModelUsage(
                existingUsage.id(),
                accountId,
                today,
                CLOUD_PROVIDER_ID,
                effectiveModel,
                effectiveHarness,
                existingUsage.inputTokens() + Math.max(0L, inputTokens),
                existingUsage.outputTokens() + Math.max(0L, outputTokens),
                existingUsage.cacheReadTokens(),
                existingUsage.cacheWriteTokens(),
                existingUsage.costUsdMicros() + cost,
                existingUsage.requestCount() + 1L
        );
        usageRepo.save(nextUsage);

        return new DebitOutcome(cost, nextBalance);
    }

    public static ManagedCloudModelView toView(ManagedCloudModel m) {
        return new ManagedCloudModelView(
                m.id(),
                m.modelId(),
                m.displayName(),
                m.vendor(),
                m.protocolType(),
                m.upstreamBaseUrl(),
                m.apiKeyEncrypted() != null && !m.apiKeyEncrypted().isBlank(),
                m.inputCostPerMtokMicros(),
                m.outputCostPerMtokMicros(),
                m.contextWindow(),
                m.supportsThinking(),
                m.supportsVision(),
                m.enabled(),
                m.sortOrder()
        );
    }

    private static String inferVendor(String modelId) {
        String low = modelId.toLowerCase();
        if (low.startsWith("gpt") || low.startsWith("o1") || low.startsWith("o3") || low.startsWith("o4")) {
            return "openai";
        }
        if (low.startsWith("claude")) {
            return "anthropic";
        }
        if (low.startsWith("deepseek")) {
            return "deepseek";
        }
        if (low.startsWith("gemini")) {
            return "google";
        }
        return "custom";
    }
}
