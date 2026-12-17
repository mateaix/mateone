package vip.mate.mateone.application.modelaccess;

import vip.mate.mateone.application.port.AgentHarnessPort;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.modelaccess.CustomProvider;
import vip.mate.mateone.domain.modelaccess.CustomProviderRepository;
import vip.mate.mateone.domain.modelaccess.DailyModelUsage;
import vip.mate.mateone.domain.modelaccess.DailyModelUsageRepository;
import vip.mate.mateone.domain.modelaccess.ModelFavorite;
import vip.mate.mateone.domain.modelaccess.ModelFavoriteRepository;
import vip.mate.mateone.domain.modelaccess.SubscriptionAccount;
import vip.mate.mateone.domain.modelaccess.SubscriptionAccountRepository;
import vip.mate.mateone.domain.modelaccess.SubscriptionPoolSelector;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

public class ModelAccessApplicationService {

    public record CustomProviderView(
            String id,
            String accountId,
            String name,
            String protocolType,
            String baseUrl,
            String apiKeyMasked,
            String modelsJson,
            boolean shareEnabled,
            boolean enabled,
            boolean ownedByCaller,
            long createdAt,
            long updatedAt
    ) {
    }

    public record UpsertProviderCommand(
            String name,
            String protocolType,
            String baseUrl,
            String apiKey,
            String modelsJson,
            boolean shareEnabled,
            boolean enabled
    ) {
    }

    public record ProbeProviderCommand(
            String providerId,
            String baseUrl,
            String apiKey,
            String protocol
    ) {
    }

    public record SubscriptionView(
            String id,
            String providerType,
            String label,
            String credentialsMasked,
            String planTier,
            int quotaRemainingPct,
            long cooldownUntil,
            int priority,
            boolean enabled,
            long createdAt,
            long updatedAt
    ) {
    }

    public record UpsertSubscriptionCommand(
            String providerType,
            String label,
            String credentials,
            String planTier,
            int quotaRemainingPct,
            long cooldownUntil,
            int priority,
            boolean enabled
    ) {
    }

    public record RecordUsageCommand(
            String usageDate,
            String providerId,
            String modelId,
            String harnessKind,
            long inputTokens,
            long outputTokens,
            long cacheReadTokens,
            long cacheWriteTokens,
            long costUsdMicros
    ) {
    }

    public record UsageSummaryView(
            long totalRequests,
            long totalInputTokens,
            long totalOutputTokens,
            long totalCacheReadTokens,
            long totalCacheWriteTokens,
            long totalCostUsdMicros,
            List<DailyModelUsage> entries
    ) {
    }

    public record ModelCatalogView(
            boolean rustBridgeHealthy,
            List<LlmBridgePort.ProviderDescriptor> builtinProviders,
            List<CustomProviderView> customProviders,
            List<CustomProviderView> sharedProviders,
            List<ModelFavorite> favorites,
            List<AgentHarnessPort.HarnessDescriptor> harnesses
    ) {
    }

    public record SharedInvokeResult(
            String providerId,
            String ownerAccountId,
            String callerAccountId,
            String modelId,
            String protocolType,
            String replyText,
            boolean sharedInvocation
    ) {
    }

    private final CustomProviderRepository providerRepo;
    private final SubscriptionAccountRepository subscriptionRepo;
    private final ModelFavoriteRepository favoriteRepo;
    private final DailyModelUsageRepository usageRepo;
    private final SecretVaultPort secretVault;
    private final LlmBridgePort llmBridge;
    private final AgentHarnessPort harnessPort;

    public ModelAccessApplicationService(
            CustomProviderRepository providerRepo,
            SubscriptionAccountRepository subscriptionRepo,
            ModelFavoriteRepository favoriteRepo,
            DailyModelUsageRepository usageRepo,
            SecretVaultPort secretVault,
            LlmBridgePort llmBridge,
            AgentHarnessPort harnessPort
    ) {
        this.providerRepo = providerRepo;
        this.subscriptionRepo = subscriptionRepo;
        this.favoriteRepo = favoriteRepo;
        this.usageRepo = usageRepo;
        this.secretVault = secretVault;
        this.llmBridge = llmBridge;
        this.harnessPort = harnessPort;
    }

    public ModelCatalogView getCatalog(String accountId) {
        List<CustomProviderView> own = providerRepo.findByAccountId(accountId).stream()
                .map(p -> toProviderView(p, true))
                .toList();
        List<CustomProviderView> shared = providerRepo.findSharedEnabled().stream()
                .filter(p -> !p.accountId().equals(accountId))
                .map(p -> toProviderView(p, false))
                .toList();
        return new ModelCatalogView(
                llmBridge.isHealthy(),
                llmBridge.listBuiltinProviders(),
                own,
                shared,
                favoriteRepo.findByAccountId(accountId),
                harnessPort.listAvailableHarnesses()
        );
    }

    public LlmBridgePort.LocalDiscoveryReport discoverLocalModels() {
        return llmBridge.discoverLocalModels();
    }

    public LlmBridgePort.ProbeProviderResult probeProvider(String accountId, ProbeProviderCommand cmd) {
        String baseUrl = cmd != null ? cmd.baseUrl() : null;
        String apiKey = cmd != null ? cmd.apiKey() : null;
        String protocol = cmd != null ? cmd.protocol() : null;
        if (cmd != null && cmd.providerId() != null && !cmd.providerId().isBlank()) {
            CustomProvider existing = providerRepo.findByIdAndAccountId(cmd.providerId().trim(), accountId)
                    .orElse(null);
            if (existing != null) {
                if (baseUrl == null || baseUrl.isBlank()) {
                    baseUrl = existing.baseUrl();
                }
                if (protocol == null || protocol.isBlank()) {
                    protocol = existing.protocolType();
                }
                if ((apiKey == null || apiKey.isBlank()) && existing.apiKeyEncrypted() != null && !existing.apiKeyEncrypted().isBlank()) {
                    apiKey = secretVault.decrypt(existing.apiKeyEncrypted());
                }
            }
        }
        return llmBridge.probeProviderModels(new LlmBridgePort.ProbeProviderRequest(baseUrl, apiKey, protocol));
    }

    public List<CustomProviderView> listProviders(String accountId) {
        return providerRepo.findByAccountId(accountId).stream()
                .map(p -> toProviderView(p, true))
                .toList();
    }

    public CustomProviderView createProvider(String accountId, UpsertProviderCommand cmd) {
        if (cmd.name() == null || cmd.name().isBlank() || cmd.baseUrl() == null || cmd.baseUrl().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.models.provider_fields_required", "Provider name and baseUrl are required");
        }
        long now = Instant.now().toEpochMilli();
        String id = "prov_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String encrypted = secretVault.encrypt(cmd.apiKey() == null ? "" : cmd.apiKey());
        String models = (cmd.modelsJson() == null || cmd.modelsJson().isBlank()) ? "[]" : cmd.modelsJson();
        String proto = (cmd.protocolType() == null || cmd.protocolType().isBlank()) ? "openai-chat" : cmd.protocolType().trim();

        CustomProvider entity = new CustomProvider(
                id, accountId, cmd.name().trim(), proto, cmd.baseUrl().trim(),
                encrypted, models, cmd.shareEnabled(), cmd.enabled(), now, now
        );
        providerRepo.save(entity);
        return toProviderView(entity, true);
    }

    public CustomProviderView updateProvider(String accountId, String providerId, UpsertProviderCommand cmd) {
        CustomProvider existing = providerRepo.findByIdAndAccountId(providerId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.models.provider_not_found", "Provider not found"));
        long now = Instant.now().toEpochMilli();
        String encrypted = (cmd.apiKey() != null && !cmd.apiKey().isBlank())
                ? secretVault.encrypt(cmd.apiKey())
                : existing.apiKeyEncrypted();
        CustomProvider updated = new CustomProvider(
                existing.id(),
                accountId,
                cmd.name() != null && !cmd.name().isBlank() ? cmd.name().trim() : existing.name(),
                cmd.protocolType() != null && !cmd.protocolType().isBlank() ? cmd.protocolType().trim() : existing.protocolType(),
                cmd.baseUrl() != null && !cmd.baseUrl().isBlank() ? cmd.baseUrl().trim() : existing.baseUrl(),
                encrypted,
                cmd.modelsJson() != null && !cmd.modelsJson().isBlank() ? cmd.modelsJson() : existing.modelsJson(),
                cmd.shareEnabled(),
                cmd.enabled(),
                existing.createdAt(),
                now
        );
        providerRepo.save(updated);
        return toProviderView(updated, true);
    }

    public void deleteProvider(String accountId, String providerId) {
        providerRepo.deleteByIdAndAccountId(providerId, accountId);
    }

    public CustomProviderView toggleProviderShare(String accountId, String providerId, boolean shareEnabled) {
        CustomProvider existing = providerRepo.findByIdAndAccountId(providerId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.models.provider_not_found", "Provider not found"));
        long now = Instant.now().toEpochMilli();
        CustomProvider updated = new CustomProvider(
                existing.id(), existing.accountId(), existing.name(), existing.protocolType(),
                existing.baseUrl(), existing.apiKeyEncrypted(), existing.modelsJson(),
                shareEnabled, existing.enabled(), existing.createdAt(), now
        );
        return toProviderView(providerRepo.save(updated), true);
    }

    public SharedInvokeResult invokeSharedProvider(
            String callerAccountId,
            String providerId,
            String modelId,
            String prompt
    ) {
        if (prompt == null || prompt.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.models.prompt_required", "prompt is required");
        }
        CustomProvider provider = providerRepo.findById(providerId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.models.provider_not_found", "Provider not found"));
        boolean isOwner = provider.accountId().equals(callerAccountId);
        if (!provider.enabled() || (!isOwner && !provider.shareEnabled())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.models.provider_not_shared", "Provider is not shared with caller");
        }
        String effectiveModel = (modelId == null || modelId.isBlank()) ? "default" : modelId.trim();
        AgentHarnessPort.TurnExecutionResult exec = harnessPort.executeTurn(new AgentHarnessPort.TurnExecutionRequest(
                "shared_" + provider.id(),
                "native",
                effectiveModel,
                prompt.trim(),
                "."
        ));
        return new SharedInvokeResult(
                provider.id(),
                provider.accountId(),
                callerAccountId,
                effectiveModel,
                provider.protocolType(),
                exec.replyText(),
                !isOwner
        );
    }

    public List<ModelFavorite> listFavorites(String accountId) {
        return favoriteRepo.findByAccountId(accountId);
    }

    public ModelFavorite addFavorite(String accountId, String providerId, String modelId) {
        if (providerId == null || providerId.isBlank() || modelId == null || modelId.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.models.provider_model_required", "providerId and modelId are required");
        }
        return favoriteRepo.findByAccountAndModel(accountId, providerId.trim(), modelId.trim())
                .orElseGet(() -> favoriteRepo.save(new ModelFavorite(
                        "fav_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                        accountId, providerId.trim(), modelId.trim(), Instant.now().toEpochMilli()
                )));
    }

    public void removeFavorite(String accountId, String providerId, String modelId) {
        favoriteRepo.findByAccountAndModel(accountId, providerId, modelId)
                .ifPresent(f -> favoriteRepo.deleteById(f.id()));
    }

    public List<SubscriptionView> listSubscriptions(String accountId) {
        return subscriptionRepo.findByAccountId(accountId).stream()
                .map(this::toSubscriptionView)
                .toList();
    }

    public SubscriptionView createSubscription(String accountId, UpsertSubscriptionCommand cmd) {
        if (cmd.providerType() == null || cmd.providerType().isBlank() || cmd.label() == null || cmd.label().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.models.subscription_fields_required", "providerType and label are required");
        }
        long now = Instant.now().toEpochMilli();
        String id = "sub_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String encrypted = secretVault.encrypt(cmd.credentials() == null ? "" : cmd.credentials());
        String tier = (cmd.planTier() == null || cmd.planTier().isBlank()) ? "pro" : cmd.planTier().trim();
        int quota = Math.max(0, Math.min(100, cmd.quotaRemainingPct()));
        SubscriptionAccount entity = new SubscriptionAccount(
                id, accountId, cmd.providerType().trim(), cmd.label().trim(), encrypted,
                tier, quota, Math.max(0, cmd.cooldownUntil()), cmd.priority(), cmd.enabled(), now, now
        );
        subscriptionRepo.save(entity);
        return toSubscriptionView(entity);
    }

    public SubscriptionView updateSubscription(String accountId, String subId, UpsertSubscriptionCommand cmd) {
        SubscriptionAccount existing = subscriptionRepo.findByIdAndAccountId(subId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.models.subscription_not_found", "Subscription not found"));
        long now = Instant.now().toEpochMilli();
        String encrypted = (cmd.credentials() != null && !cmd.credentials().isBlank())
                ? secretVault.encrypt(cmd.credentials())
                : existing.credentialsEncrypted();
        int nextQuota = Math.max(0, Math.min(100, cmd.quotaRemainingPct()));
        long nextCooldown = Math.max(0, cmd.cooldownUntil());
        if (nextCooldown <= now) {
            nextCooldown = 0L;
        } else if (existing.cooldownUntil() > now
                && nextCooldown == existing.cooldownUntil()
                && (nextQuota > existing.quotaRemainingPct() || nextQuota >= 50)) {
            // Reconcile stale cooldown lock when quota refresh shows recovered headroom
            nextCooldown = 0L;
        }
        SubscriptionAccount updated = new SubscriptionAccount(
                existing.id(),
                accountId,
                cmd.providerType() != null && !cmd.providerType().isBlank() ? cmd.providerType().trim() : existing.providerType(),
                cmd.label() != null && !cmd.label().isBlank() ? cmd.label().trim() : existing.label(),
                encrypted,
                cmd.planTier() != null && !cmd.planTier().isBlank() ? cmd.planTier().trim() : existing.planTier(),
                nextQuota,
                nextCooldown,
                cmd.priority(),
                cmd.enabled(),
                existing.createdAt(),
                now
        );
        subscriptionRepo.save(updated);
        return toSubscriptionView(updated);
    }

    public void deleteSubscription(String accountId, String subId) {
        subscriptionRepo.deleteByIdAndAccountId(subId, accountId);
    }

    public SubscriptionView selectSubscription(String accountId, String providerType) {
        long now = Instant.now().toEpochMilli();
        List<SubscriptionAccount> candidates = subscriptionRepo.findByAccountId(accountId);
        SubscriptionAccount chosen = SubscriptionPoolSelector.selectBest(candidates, providerType, now)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.models.no_healthy_subscription", "No healthy subscription account available"));
        return toSubscriptionView(chosen);
    }

    public DailyModelUsage recordUsage(String accountId, RecordUsageCommand cmd) {
        String date = (cmd.usageDate() == null || cmd.usageDate().isBlank())
                ? LocalDate.now(ZoneOffset.UTC).toString()
                : cmd.usageDate().trim();
        String provider = (cmd.providerId() == null || cmd.providerId().isBlank()) ? "unknown" : cmd.providerId().trim();
        String model = (cmd.modelId() == null || cmd.modelId().isBlank()) ? "unknown" : cmd.modelId().trim();
        String harness = (cmd.harnessKind() == null || cmd.harnessKind().isBlank()) ? "pi" : cmd.harnessKind().trim();

        var existing = usageRepo.findBucket(accountId, date, provider, model, harness);
        DailyModelUsage next = existing
                .map(cur -> new DailyModelUsage(
                        cur.id(), accountId, date, provider, model, harness,
                        cur.inputTokens() + Math.max(0, cmd.inputTokens()),
                        cur.outputTokens() + Math.max(0, cmd.outputTokens()),
                        cur.cacheReadTokens() + Math.max(0, cmd.cacheReadTokens()),
                        cur.cacheWriteTokens() + Math.max(0, cmd.cacheWriteTokens()),
                        cur.costUsdMicros() + Math.max(0, cmd.costUsdMicros()),
                        cur.requestCount() + 1
                ))
                .orElseGet(() -> new DailyModelUsage(
                        "usg_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                        accountId, date, provider, model, harness,
                        Math.max(0, cmd.inputTokens()),
                        Math.max(0, cmd.outputTokens()),
                        Math.max(0, cmd.cacheReadTokens()),
                        Math.max(0, cmd.cacheWriteTokens()),
                        Math.max(0, cmd.costUsdMicros()),
                        1
                ));
        return usageRepo.save(next);
    }

    public List<DailyModelUsage> getDailyUsage(String accountId) {
        return usageRepo.findByAccountId(accountId);
    }

    public UsageSummaryView getUsageSummary(String accountId) {
        List<DailyModelUsage> entries = usageRepo.findByAccountId(accountId);
        long reqs = 0, inp = 0, out = 0, cr = 0, cw = 0, cost = 0;
        for (DailyModelUsage e : entries) {
            reqs += e.requestCount();
            inp += e.inputTokens();
            out += e.outputTokens();
            cr += e.cacheReadTokens();
            cw += e.cacheWriteTokens();
            cost += e.costUsdMicros();
        }
        return new UsageSummaryView(reqs, inp, out, cr, cw, cost, entries);
    }

    private CustomProviderView toProviderView(CustomProvider p, boolean owned) {
        String plain = p.apiKeyEncrypted() == null || p.apiKeyEncrypted().isEmpty()
                ? "" : secretVault.decrypt(p.apiKeyEncrypted());
        return new CustomProviderView(
                p.id(), p.accountId(), p.name(), p.protocolType(), p.baseUrl(),
                secretVault.mask(plain), p.modelsJson(), p.shareEnabled(), p.enabled(),
                owned, p.createdAt(), p.updatedAt()
        );
    }

    private SubscriptionView toSubscriptionView(SubscriptionAccount s) {
        String plain = s.credentialsEncrypted() == null || s.credentialsEncrypted().isEmpty()
                ? "" : secretVault.decrypt(s.credentialsEncrypted());
        long now = Instant.now().toEpochMilli();
        long effectiveCooldown = (s.cooldownUntil() > 0 && s.cooldownUntil() > now) ? s.cooldownUntil() : 0L;
        return new SubscriptionView(
                s.id(), s.providerType(), s.label(), secretVault.mask(plain),
                s.planTier(), s.quotaRemainingPct(), effectiveCooldown, s.priority(),
                s.enabled(), s.createdAt(), s.updatedAt()
        );
    }
}
