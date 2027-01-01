package vip.mate.mateone.application.modelaccess;

import vip.mate.mateone.application.harness.HarnessCapabilityApplicationService;
import vip.mate.mateone.application.port.CloudLlmProxyPort;
import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseGovernanceApplicationService;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.modelaccess.AccountWallet;
import vip.mate.mateone.domain.modelaccess.BillingRepository;
import vip.mate.mateone.domain.modelaccess.DailyModelUsage;
import vip.mate.mateone.domain.modelaccess.DailyModelUsageRepository;
import vip.mate.mateone.domain.modelaccess.ManagedCloudModel;
import vip.mate.mateone.domain.modelaccess.ModelDistributionPolicy;
import vip.mate.mateone.domain.modelaccess.ModelDistributionPolicyRepository;
import vip.mate.mateone.domain.modelaccess.ModelUpstreamChannel;
import vip.mate.mateone.domain.modelaccess.ModelUpstreamChannelRepository;
import vip.mate.mateone.domain.modelaccess.UpstreamChannelScheduler;
import vip.mate.mateone.domain.security.CloudDlpScanner;
import vip.mate.mateone.domain.security.TokenBucketRateLimiter;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;

public class CloudModelGatewayApplicationService {

    private static final long PREFLIGHT_RESERVE_MICROS = 1_000L;
    private static final long AUTH_COOLDOWN_MS = 600_000L;
    private static final long RATE_LIMIT_BASE_COOLDOWN_MS = 30_000L;
    private static final long TRANSIENT_BASE_COOLDOWN_MS = 15_000L;
    private static final long MAX_TRANSIENT_COOLDOWN_MS = 300_000L;

    public record AccessibleCloudModelView(
            String modelId,
            String displayName,
            String vendor,
            String protocolType,
            int contextWindow,
            boolean supportsThinking,
            boolean supportsVision,
            long inputCostPerMtokMicros,
            long outputCostPerMtokMicros,
            int priceMultiplierBps,
            int rpmLimit,
            long dailyTokenLimit,
            String fallbackModelId,
            String routingStrategy,
            int healthyChannels,
            int totalChannels,
            int sortOrder
    ) {
    }

    public record WalletSummary(
            String planTier,
            long balanceUsdMicros,
            long totalSpentUsdMicros
    ) {
    }

    public record HarnessBootstrapSummary(
            String effectiveVersion,
            String etag,
            String defaultHarness,
            List<String> allowedHarnesses,
            List<String> blockedHarnesses,
            String approvalMode,
            int maxStepsPerTurn,
            int turnTimeoutSeconds,
            int deliveredSkillsCount,
            int managedMcpServersCount
    ) {
    }

    public record AuxiliaryModelHealthSummary(
            int totalChannels,
            int healthyChannels,
            int degradedChannels
    ) {
    }

    public record CloudBootstrapMeta(
            String region,
            String minClientVersion,
            List<String> relayEndpoints,
            Map<String, Boolean> featureFlags,
            Map<String, String> featureFlagPayloads,
            AuxiliaryModelHealthSummary auxiliaryModelHealth
    ) {
    }

    public record CloudBootstrapDefaults(
            String region,
            String minClientVersion,
            List<String> relayEndpoints
    ) {
        public static CloudBootstrapDefaults defaults() {
            return new CloudBootstrapDefaults("cn", "0.3.0", List.of("http://127.0.0.1:8083"));
        }
    }

    public record ClientBootstrapBundle(
            String configVersion,
            String etag,
            String gatewayBaseUrl,
            List<String> supportedProtocols,
            WalletSummary wallet,
            List<AccessibleCloudModelView> models,
            EnterpriseGovernanceApplicationService.GovernancePolicySnapshot governance,
            HarnessBootstrapSummary harness,
            CloudBootstrapMeta cloud,
            long generatedAtMs
    ) {
    }

    public record GatewayDispatchCommand(
            String accountId,
            String tenantId,
            String incomingProtocol,
            String modelId,
            String rawRequestBodyJson,
            boolean stream,
            Map<String, String> extraHeaders
    ) {
    }

    public record GatewayDispatchResult(
            int httpStatus,
            String contentType,
            String body,
            String resolvedModelId,
            String channelName,
            boolean fallbackUsed,
            long costUsdMicros,
            int dlpHits,
            long inputTokens,
            long outputTokens
    ) {
    }

    private record CandidateTarget(
            ManagedCloudModel model,
            ModelUpstreamChannel channel,
            boolean synthetic,
            boolean fallback,
            String decryptedApiKey,
            int priceMultiplierBps
    ) {
    }

    private final BillingRepository billingRepo;
    private final ModelUpstreamChannelRepository channelRepo;
    private final ModelDistributionPolicyRepository policyRepo;
    private final DailyModelUsageRepository usageRepo;
    private final AccountRepository accountRepo;
    private final SaasBillingApplicationService saasBilling;
    private final EnterpriseGovernanceApplicationService governanceService;
    private final SecretVaultPort secretVault;
    private final CloudLlmProxyPort proxyPort;
    private final AuditApplicationService auditService;
    private final HarnessCapabilityApplicationService harnessCapabilityService;
    private final vip.mate.mateone.application.release.ClientReleaseControlApplicationService releaseControlService;
    private final CloudBootstrapDefaults cloudDefaults;
    private final AtomicLong selectionSeq = new AtomicLong(0L);
    private static final int MAX_RPM_LIMITER_ENTRIES = 10_000;
    private final ConcurrentHashMap<String, TokenBucketRateLimiter> rpmLimiters = new ConcurrentHashMap<>();

    public CloudModelGatewayApplicationService(
            BillingRepository billingRepo,
            ModelUpstreamChannelRepository channelRepo,
            ModelDistributionPolicyRepository policyRepo,
            DailyModelUsageRepository usageRepo,
            AccountRepository accountRepo,
            SaasBillingApplicationService saasBilling,
            EnterpriseGovernanceApplicationService governanceService,
            SecretVaultPort secretVault,
            CloudLlmProxyPort proxyPort,
            AuditApplicationService auditService
    ) {
        this(
                billingRepo, channelRepo, policyRepo, usageRepo, accountRepo,
                saasBilling, governanceService, secretVault, proxyPort, auditService, null, null, null
        );
    }

    public CloudModelGatewayApplicationService(
            BillingRepository billingRepo,
            ModelUpstreamChannelRepository channelRepo,
            ModelDistributionPolicyRepository policyRepo,
            DailyModelUsageRepository usageRepo,
            AccountRepository accountRepo,
            SaasBillingApplicationService saasBilling,
            EnterpriseGovernanceApplicationService governanceService,
            SecretVaultPort secretVault,
            CloudLlmProxyPort proxyPort,
            AuditApplicationService auditService,
            HarnessCapabilityApplicationService harnessCapabilityService
    ) {
        this(
                billingRepo, channelRepo, policyRepo, usageRepo, accountRepo,
                saasBilling, governanceService, secretVault, proxyPort, auditService,
                harnessCapabilityService, null, null
        );
    }

    public CloudModelGatewayApplicationService(
            BillingRepository billingRepo,
            ModelUpstreamChannelRepository channelRepo,
            ModelDistributionPolicyRepository policyRepo,
            DailyModelUsageRepository usageRepo,
            AccountRepository accountRepo,
            SaasBillingApplicationService saasBilling,
            EnterpriseGovernanceApplicationService governanceService,
            SecretVaultPort secretVault,
            CloudLlmProxyPort proxyPort,
            AuditApplicationService auditService,
            HarnessCapabilityApplicationService harnessCapabilityService,
            vip.mate.mateone.application.release.ClientReleaseControlApplicationService releaseControlService,
            CloudBootstrapDefaults cloudDefaults
    ) {
        this.billingRepo = billingRepo;
        this.channelRepo = channelRepo;
        this.policyRepo = policyRepo;
        this.usageRepo = usageRepo;
        this.accountRepo = accountRepo;
        this.saasBilling = saasBilling;
        this.governanceService = governanceService;
        this.secretVault = secretVault;
        this.proxyPort = proxyPort;
        this.auditService = auditService;
        this.harnessCapabilityService = harnessCapabilityService;
        this.releaseControlService = releaseControlService;
        this.cloudDefaults = cloudDefaults != null ? cloudDefaults : CloudBootstrapDefaults.defaults();
    }

    public List<AccessibleCloudModelView> listAccessibleModels(String accountId, String tenantId) {
        AccountWallet wallet = saasBilling.getOrCreateWallet(accountId);
        long now = Instant.now().toEpochMilli();
        List<ModelDistributionPolicy> allPolicies = policyRepo != null ? policyRepo.findAll() : List.of();
        List<ModelUpstreamChannel> allChannels = channelRepo != null ? channelRepo.findAll() : List.of();

        List<AccessibleCloudModelView> result = new ArrayList<>();
        for (ManagedCloudModel m : billingRepo.findAllManagedModels()) {
            if (!m.enabled()) {
                continue;
            }
            ModelDistributionPolicy policy = ModelDistributionPolicy.resolveEffective(
                    allPolicies, tenantId, wallet.planTier(), m.modelId()
            );
            if (!policy.allowed()) {
                continue;
            }
            List<ModelUpstreamChannel> modelChannels = allChannels.stream()
                    .filter(ch -> ch.modelId().equalsIgnoreCase(m.modelId()))
                    .toList();
            int total;
            int healthy;
            if (modelChannels.isEmpty()) {
                boolean configured = hasConfiguredKey(m.apiKeyEncrypted());
                total = 1;
                healthy = configured ? 1 : 0;
            } else {
                total = modelChannels.size();
                healthy = (int) modelChannels.stream().filter(ch -> ch.isAvailableAt(now)).count();
            }
            long effIn = applyMultiplier(m.inputCostPerMtokMicros(), policy.priceMultiplierBps());
            long effOut = applyMultiplier(m.outputCostPerMtokMicros(), policy.priceMultiplierBps());
            result.add(new AccessibleCloudModelView(
                    m.modelId(),
                    m.displayName(),
                    m.vendor(),
                    m.protocolType(),
                    m.contextWindow(),
                    m.supportsThinking(),
                    m.supportsVision(),
                    effIn,
                    effOut,
                    policy.priceMultiplierBps(),
                    policy.rpmLimit(),
                    policy.dailyTokenLimit(),
                    policy.fallbackModelId(),
                    policy.routingStrategy(),
                    healthy,
                    total,
                    m.sortOrder()
            ));
        }
        result.sort(Comparator.comparingInt(AccessibleCloudModelView::sortOrder)
                .thenComparing(AccessibleCloudModelView::modelId));
        return result;
    }

    public ClientBootstrapBundle buildClientBootstrap(String accountId, String tenantId, String gatewayBaseUrl) {
        return buildClientBootstrap(accountId, tenantId, gatewayBaseUrl, null, null);
    }

    public ClientBootstrapBundle buildClientBootstrap(
            String accountId,
            String tenantId,
            String gatewayBaseUrl,
            String clientVersion,
            String clientRegion
    ) {
        AccountWallet wallet = saasBilling.getOrCreateWallet(accountId);
        List<AccessibleCloudModelView> models = listAccessibleModels(accountId, tenantId);
        var gov = governanceService.getPolicy(tenantId);

        StringBuilder digestInput = new StringBuilder();
        digestInput.append(tenantId == null ? "org-default" : tenantId).append('|')
                .append(wallet.planTier()).append('|')
                .append("gov:").append(gov.policyVersion()).append('|');
        int totalChannels = 0;
        int healthyChannels = 0;
        for (AccessibleCloudModelView m : models) {
            totalChannels += m.totalChannels();
            healthyChannels += m.healthyChannels();
            digestInput.append(m.modelId()).append(':')
                    .append(m.inputCostPerMtokMicros()).append(':')
                    .append(m.outputCostPerMtokMicros()).append(':')
                    .append(m.priceMultiplierBps()).append(':')
                    .append(m.rpmLimit()).append(':')
                    .append(m.dailyTokenLimit()).append(':')
                    .append(m.fallbackModelId()).append(':')
                    .append(m.routingStrategy()).append(':')
                    .append(m.healthyChannels()).append(';');
        }
        HarnessBootstrapSummary harnessSummary = null;
        if (harnessCapabilityService != null) {
            var eff = harnessCapabilityService.resolveEffectiveBundle(accountId, tenantId, null);
            harnessSummary = new HarnessBootstrapSummary(
                    eff.effectiveVersion(),
                    eff.etag(),
                    eff.defaultHarness(),
                    eff.allowedHarnesses(),
                    eff.blockedHarnesses(),
                    eff.approvalMode(),
                    eff.maxStepsPerTurn(),
                    eff.turnTimeoutSeconds(),
                    eff.skills().size(),
                    eff.managedMcpServers().size()
            );
            digestInput.append("hb:").append(eff.etag()).append('|');
        }
        String effRegion = (clientRegion == null || clientRegion.isBlank())
                ? cloudDefaults.region()
                : clientRegion.trim().toLowerCase(java.util.Locale.ROOT);
        Map<String, Boolean> flags = Map.of();
        Map<String, String> flagPayloads = Map.of();
        String flagDigest = "none";
        if (releaseControlService != null) {
            var eval = releaseControlService.evaluateFlags(accountId, tenantId, effRegion, clientVersion);
            flags = eval.flags();
            flagPayloads = eval.payloads();
            flagDigest = eval.digest();
        }
        CloudBootstrapMeta cloudMeta = new CloudBootstrapMeta(
                effRegion,
                cloudDefaults.minClientVersion(),
                cloudDefaults.relayEndpoints(),
                flags,
                flagPayloads,
                new AuxiliaryModelHealthSummary(totalChannels, healthyChannels, Math.max(0, totalChannels - healthyChannels))
        );
        digestInput.append("cloud:").append(effRegion).append(':')
                .append(cloudDefaults.minClientVersion()).append(':')
                .append(flagDigest).append(':')
                .append(healthyChannels).append('/').append(totalChannels).append('|');

        String hash = sha256Hex(digestInput.toString()).substring(0, 16);
        String etag = "\"" + hash + "\"";
        String version = "v" + gov.policyVersion() + "-" + hash.substring(0, 8);
        return new ClientBootstrapBundle(
                version,
                etag,
                gatewayBaseUrl,
                List.of("openai-chat", "openai-responses", "anthropic"),
                new WalletSummary(wallet.planTier(), wallet.balanceUsdMicros(), wallet.totalSpentUsdMicros()),
                models,
                gov,
                harnessSummary,
                cloudMeta,
                Instant.now().toEpochMilli()
        );
    }

    public GatewayDispatchResult dispatch(GatewayDispatchCommand cmd, Consumer<byte[]> streamChunkConsumer) {
        if (cmd == null || cmd.modelId() == null || cmd.modelId().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.gateway.model_required", "Model ID is required");
        }
        String accountId = cmd.accountId();
        String tenantId = (cmd.tenantId() == null || cmd.tenantId().isBlank()) ? "org-default" : cmd.tenantId().trim();
        String requestedModelId = cmd.modelId().trim();

        saasBilling.requireSufficientBalance(accountId);
        AccountWallet wallet = saasBilling.getOrCreateWallet(accountId);

        ManagedCloudModel primaryModel = billingRepo.findManagedModelByModelId(requestedModelId)
                .filter(ManagedCloudModel::enabled)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.gateway.model_not_found",
                        "Requested cloud model was not found"
                ));

        List<ModelDistributionPolicy> allPolicies = policyRepo != null ? policyRepo.findAll() : List.of();
        ModelDistributionPolicy policy = ModelDistributionPolicy.resolveEffective(
                allPolicies, tenantId, wallet.planTier(), primaryModel.modelId()
        );
        if (!policy.allowed()) {
            throw new DomainException(
                    ErrorCode.FORBIDDEN,
                    "error.gateway.model_not_allowed",
                    "Requested cloud model is not allowed by distribution policy"
            );
        }

        enforceRpmLimit(accountId, primaryModel.modelId(), policy.rpmLimit());
        enforceDailyTokenQuota(accountId, primaryModel.modelId(), policy.dailyTokenLimit());

        String payloadToSend = cmd.rawRequestBodyJson() == null ? "{}" : cmd.rawRequestBodyJson();
        int dlpHits = 0;
        var gov = governanceService.getPolicy(tenantId);
        if (gov != null && gov.dlp() != null && gov.dlp().enabled()) {
            var dlp = gov.dlp();
            CloudDlpScanner.ScanResult scan = CloudDlpScanner.scan(
                    payloadToSend,
                    new CloudDlpScanner.DlpConfig(
                            dlp.enabled(),
                            dlp.action(),
                            dlp.detectApiKeys(),
                            dlp.detectPrivateKeys(),
                            dlp.detectCredentialsAndJwts(),
                            dlp.detectPrivateIps(),
                            dlp.detectPii(),
                            dlp.customTerms()
                    )
            );
            dlpHits = scan.hitCount();
            if (scan.blocked()) {
                recordAudit(tenantId, accountId, "gateway.dlp_blocked", primaryModel.modelId(), "denied",
                        "{\"hits\":" + scan.hitCount() + "}");
                throw new DomainException(
                        ErrorCode.FORBIDDEN,
                        "error.gateway.dlp_blocked",
                        "Request blocked by organization DLP policy"
                );
            }
            if (scan.hitCount() > 0) {
                payloadToSend = scan.sanitizedPayload();
                recordAudit(tenantId, accountId, "gateway.dlp_redacted", primaryModel.modelId(), "success",
                        "{\"hits\":" + scan.hitCount() + "}");
            }
        }

        long now = Instant.now().toEpochMilli();
        String preferredRegion = accountRepo.findById(accountId).map(Account::region).orElse("global");
        long seed = selectionSeq.getAndIncrement();

        List<CandidateTarget> candidates = new ArrayList<>();
        appendCandidates(candidates, primaryModel, policy, preferredRegion, now, seed, false);

        if (policy.fallbackModelId() != null && !policy.fallbackModelId().isBlank()
                && !policy.fallbackModelId().equalsIgnoreCase(primaryModel.modelId())) {
            ManagedCloudModel fallbackModel = billingRepo.findManagedModelByModelId(policy.fallbackModelId().trim())
                    .filter(ManagedCloudModel::enabled)
                    .orElse(null);
            if (fallbackModel != null) {
                ModelDistributionPolicy fbPolicy = ModelDistributionPolicy.resolveEffective(
                        allPolicies, tenantId, wallet.planTier(), fallbackModel.modelId()
                );
                if (fbPolicy.allowed()) {
                    appendCandidates(candidates, fallbackModel, fbPolicy, preferredRegion, now, seed, true);
                }
            }
        }

        if (candidates.isEmpty()) {
            throw new DomainException(
                    ErrorCode.UPSTREAM_ERROR,
                    "error.gateway.no_healthy_channel",
                    "No healthy upstream channel is currently available"
            );
        }

        long reservedMicros = Math.min(wallet.balanceUsdMicros(), PREFLIGHT_RESERVE_MICROS);
        if (reservedMicros > 0L && !saasBilling.tryReserveCredits(accountId, reservedMicros)) {
            throw new DomainException(
                    ErrorCode.FORBIDDEN,
                    "INSUFFICIENT_CREDITS",
                    "Insufficient MateOne AI Cloud credits. Please recharge or switch to a local model / CLI."
            );
        }

        boolean settled = false;
        String lastError = "All upstream channels failed";
        try {
            for (CandidateTarget candidate : candidates) {
                CloudLlmProxyPort.ProxyRequest proxyReq = new CloudLlmProxyPort.ProxyRequest(
                        cmd.incomingProtocol(),
                        candidate.channel().protocolType(),
                        candidate.channel().upstreamBaseUrl(),
                        candidate.decryptedApiKey(),
                        candidate.channel().effectiveUpstreamModelId(),
                        payloadToSend,
                        cmd.stream(),
                        cmd.extraHeaders()
                );

                CloudLlmProxyPort.ProxyResponse resp = cmd.stream()
                        ? proxyPort.executeStream(proxyReq, streamChunkConsumer)
                        : proxyPort.execute(proxyReq);

                long attemptNow = Instant.now().toEpochMilli();
                if (resp.success()) {
                    if (!candidate.synthetic() && channelRepo != null) {
                        channelRepo.save(candidate.channel().withSuccess(attemptNow));
                    }
                    var debit = saasBilling.settleCloudUsageAndDebit(
                            accountId,
                            candidate.model().modelId(),
                            "gateway",
                            resp.inputTokens(),
                            resp.outputTokens(),
                            candidate.model().inputCostPerMtokMicros(),
                            candidate.model().outputCostPerMtokMicros(),
                            candidate.priceMultiplierBps(),
                            reservedMicros
                    );
                    settled = true;
                    return new GatewayDispatchResult(
                            resp.httpStatus() > 0 ? resp.httpStatus() : 200,
                            resp.contentType(),
                            resp.body(),
                            candidate.model().modelId(),
                            candidate.channel().channelName(),
                            candidate.fallback(),
                            debit.costUsdMicros(),
                            dlpHits,
                            resp.inputTokens(),
                            resp.outputTokens()
                    );
                }

                lastError = resp.errorMessage() != null && !resp.errorMessage().isBlank()
                        ? resp.errorMessage()
                        : ("Upstream HTTP " + resp.httpStatus());

                if (!resp.retryable() && !resp.authError()) {
                    saasBilling.releaseReservation(accountId, reservedMicros);
                    settled = true;
                    return new GatewayDispatchResult(
                            resp.httpStatus() > 0 ? resp.httpStatus() : 400,
                            resp.contentType(),
                            resp.body(),
                            candidate.model().modelId(),
                            candidate.channel().channelName(),
                            candidate.fallback(),
                            0L,
                            dlpHits,
                            0L,
                            0L
                    );
                }

                if (!candidate.synthetic() && channelRepo != null) {
                    long cooldownMs = computeCooldownMs(resp.httpStatus(), resp.authError(), candidate.channel().consecutiveFailures());
                    channelRepo.save(candidate.channel().withFailure(attemptNow, cooldownMs, lastError));
                }
            }
        } finally {
            if (!settled && reservedMicros > 0L) {
                saasBilling.releaseReservation(accountId, reservedMicros);
            }
        }

        throw new DomainException(
                ErrorCode.UPSTREAM_ERROR,
                "error.gateway.no_healthy_channel",
                lastError
        );
    }

    private void appendCandidates(
            List<CandidateTarget> out,
            ManagedCloudModel model,
            ModelDistributionPolicy policy,
            String preferredRegion,
            long nowMs,
            long seed,
            boolean isFallback
    ) {
        List<ModelUpstreamChannel> configuredChannels = channelRepo != null
                ? channelRepo.findByModelId(model.modelId())
                : List.of();
        if (!configuredChannels.isEmpty()) {
            List<ModelUpstreamChannel> ordered = UpstreamChannelScheduler.orderCandidates(
                    configuredChannels, policy.routingStrategy(), preferredRegion, nowMs, seed
            );
            for (ModelUpstreamChannel ch : ordered) {
                String apiKey = decryptKey(ch.apiKeyEncrypted());
                if (apiKey.isBlank()) {
                    continue;
                }
                out.add(new CandidateTarget(model, ch, false, isFallback, apiKey, policy.priceMultiplierBps()));
            }
            return;
        }
        String fallbackKey = decryptKey(model.apiKeyEncrypted());
        if (!fallbackKey.isBlank()) {
            ModelUpstreamChannel synthetic = new ModelUpstreamChannel(
                    "syn_" + model.id(),
                    model.modelId(),
                    model.displayName() + " (default)",
                    model.vendor(),
                    model.protocolType(),
                    model.upstreamBaseUrl(),
                    model.modelId(),
                    model.apiKeyEncrypted(),
                    100,
                    10,
                    "global",
                    0,
                    true,
                    "healthy",
                    0,
                    0L,
                    null,
                    null,
                    model.createdAt(),
                    model.updatedAt()
            );
            out.add(new CandidateTarget(model, synthetic, true, isFallback, fallbackKey, policy.priceMultiplierBps()));
        }
    }

    private void enforceRpmLimit(String accountId, String modelId, int rpmLimit) {
        if (rpmLimit <= 0) {
            return;
        }
        String bucketKey = accountId + "::" + modelId.toLowerCase() + "::" + rpmLimit;
        if (!rpmLimiters.containsKey(bucketKey) && rpmLimiters.size() >= MAX_RPM_LIMITER_ENTRIES) {
            rpmLimiters.clear();
        }
        TokenBucketRateLimiter limiter = rpmLimiters.computeIfAbsent(
                bucketKey,
                ignored -> new TokenBucketRateLimiter(rpmLimit, rpmLimit / 60.0)
        );
        long remaining = limiter.tryConsume(bucketKey, System.nanoTime());
        if (remaining < 0L) {
            throw new DomainException(
                    ErrorCode.RATE_LIMITED,
                    "error.gateway.rpm_exceeded",
                    "Rate limit (RPM) exceeded for model " + modelId
            );
        }
    }

    private void enforceDailyTokenQuota(String accountId, String modelId, long dailyTokenLimit) {
        if (dailyTokenLimit <= 0L) {
            return;
        }
        String today = LocalDate.now(ZoneOffset.UTC).toString();
        long usedToday = usageRepo.findByAccountId(accountId).stream()
                .filter(u -> today.equals(u.usageDate()) && modelId.equalsIgnoreCase(u.modelId()))
                .mapToLong(u -> u.inputTokens() + u.outputTokens())
                .sum();
        if (usedToday >= dailyTokenLimit) {
            throw new DomainException(
                    ErrorCode.RATE_LIMITED,
                    "error.gateway.daily_quota_exceeded",
                    "Daily token quota exceeded for model " + modelId
            );
        }
    }

    private boolean hasConfiguredKey(String encrypted) {
        return !decryptKey(encrypted).isBlank();
    }

    private String decryptKey(String encrypted) {
        if (encrypted == null || encrypted.isBlank()) {
            return "";
        }
        String plain = secretVault.decrypt(encrypted);
        return plain == null ? "" : plain.trim();
    }

    private static long computeCooldownMs(int httpStatus, boolean authError, int prevFailures) {
        if (authError) {
            return AUTH_COOLDOWN_MS;
        }
        long base = (httpStatus == 429) ? RATE_LIMIT_BASE_COOLDOWN_MS : TRANSIENT_BASE_COOLDOWN_MS;
        int shift = Math.min(4, Math.max(0, prevFailures));
        return Math.min(MAX_TRANSIENT_COOLDOWN_MS, base << shift);
    }

    private static long applyMultiplier(long baseMicros, int multiplierBps) {
        return (Math.max(0L, baseMicros) * Math.max(0L, multiplierBps) + 5_000L) / 10_000L;
    }

    private void recordAudit(String tenantId, String accountId, String action, String resourceId, String outcome, String detail) {
        if (auditService == null) {
            return;
        }
        try {
            auditService.appendLog(accountId, new AuditApplicationService.AppendAuditCommand(
                    tenantId, action, "cloud_gateway", resourceId, outcome, detail
            ));
        } catch (Exception ignored) {
            // Do not break gateway calls on audit write failure
        }
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
