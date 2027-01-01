package vip.mate.mateone.infrastructure.config;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import vip.mate.mateone.application.appearance.AppearanceApplicationService;
import vip.mate.mateone.application.appearance.PreferencesApplicationService;
import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.application.auth.CloudAuthApplicationService;
import vip.mate.mateone.application.automation.GoalApplicationService;
import vip.mate.mateone.application.automation.SchedulerApplicationService;
import vip.mate.mateone.application.bot.BotApplicationService;
import vip.mate.mateone.application.bot.BotGroupApplicationService;
import vip.mate.mateone.application.device.DeviceApplicationService;
import vip.mate.mateone.application.harness.HarnessCapabilityApplicationService;
import vip.mate.mateone.application.im.ImGatewayApplicationService;
import vip.mate.mateone.application.marketplace.MarketplaceApplicationService;
import vip.mate.mateone.application.media.MediaApplicationService;
import vip.mate.mateone.application.memory.MemoryApplicationService;
import vip.mate.mateone.application.modelaccess.CloudModelGatewayApplicationService;
import vip.mate.mateone.application.modelaccess.ModelAccessApplicationService;
import vip.mate.mateone.application.modelaccess.SaasBillingApplicationService;
import vip.mate.mateone.application.orca.OrcaApplicationService;
import vip.mate.mateone.application.pr.PrFollowupApplicationService;
import vip.mate.mateone.application.release.ClientReleaseControlApplicationService;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.application.session.SessionApplicationService;
import vip.mate.mateone.application.session.SubagentApplicationService;
import vip.mate.mateone.application.automation.EnterpriseAutomationApplicationService;
import vip.mate.mateone.application.device.ComputeOffloadApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseGovernanceApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.application.tenant.ExecutiveRoiApplicationService;
import vip.mate.mateone.application.tenant.TenantApplicationService;
import vip.mate.mateone.application.workflow.WorkflowApplicationService;
import vip.mate.mateone.application.port.AgentHarnessPort;
import vip.mate.mateone.application.port.CloudLlmProxyPort;
import vip.mate.mateone.application.port.ComputeOffloadExecutorPort;
import vip.mate.mateone.application.port.EnterpriseJsonCodecPort;
import vip.mate.mateone.application.port.GitHostingPort;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.application.port.OrcaTopologyCodecPort;
import vip.mate.mateone.application.port.PasswordHasherPort;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.application.port.TokenIssuerPort;
import vip.mate.mateone.application.port.WorkflowDefinitionCodecPort;
import vip.mate.mateone.application.port.WorkspaceFilePort;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.automation.ScheduleRepository;
import vip.mate.mateone.domain.automation.SessionGoalRepository;
import vip.mate.mateone.domain.bot.BotGroupRepository;
import vip.mate.mateone.domain.bot.BotProfileRepository;
import vip.mate.mateone.domain.device.CloudComputerRepository;
import vip.mate.mateone.domain.device.SshHostRepository;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository;
import vip.mate.mateone.domain.harness.DeviceControlRepository;
import vip.mate.mateone.domain.harness.HarnessCapabilityBundleRepository;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.domain.identity.PasswordResetTokenRepository;
import vip.mate.mateone.domain.identity.RefreshTokenRepository;
import vip.mate.mateone.domain.identity.ScopedApiKeyRepository;
import vip.mate.mateone.domain.im.ImGatewayRepository;
import vip.mate.mateone.domain.marketplace.CustomMcpServerRepository;
import vip.mate.mateone.domain.marketplace.GhostCardRepository;
import vip.mate.mateone.domain.marketplace.McpAppViewStateRepository;
import vip.mate.mateone.domain.marketplace.PluginRepository;
import vip.mate.mateone.domain.marketplace.SkillRepository;
import vip.mate.mateone.domain.media.MediaBlobRepository;
import vip.mate.mateone.domain.memory.MemoryEdgeRepository;
import vip.mate.mateone.domain.memory.MemoryEntryRepository;
import vip.mate.mateone.domain.modelaccess.BillingRepository;
import vip.mate.mateone.domain.modelaccess.CustomProviderRepository;
import vip.mate.mateone.domain.modelaccess.DailyModelUsageRepository;
import vip.mate.mateone.domain.modelaccess.ModelDistributionPolicyRepository;
import vip.mate.mateone.domain.modelaccess.ModelFavoriteRepository;
import vip.mate.mateone.domain.modelaccess.ModelUpstreamChannelRepository;
import vip.mate.mateone.domain.modelaccess.SubscriptionAccountRepository;
import vip.mate.mateone.domain.orca.OrcaRepository;
import vip.mate.mateone.domain.pr.PrFollowupRepository;
import vip.mate.mateone.domain.security.SecurityAuditLogRepository;
import vip.mate.mateone.domain.session.AgentHandoffRepository;
import vip.mate.mateone.domain.session.AgentSessionRepository;
import vip.mate.mateone.domain.session.SessionMessageRepository;
import vip.mate.mateone.domain.session.SessionShareRepository;
import vip.mate.mateone.domain.session.SubagentRunRepository;
import vip.mate.mateone.domain.session.TaskTagRepository;
import vip.mate.mateone.domain.tenant.TenantRepository;
import vip.mate.mateone.domain.workflow.WorkflowRepository;

@Configuration
public class MateOneApplicationWiringConfig {

    @Bean
    public AuthApplicationService authApplicationService(
            AccountRepository accountRepository,
            DeviceRepository deviceRepository,
            AppearancePreferenceRepository appearanceRepository,
            PasswordHasherPort passwordHasher,
            TokenIssuerPort tokenIssuer,
            RefreshTokenRepository refreshTokenRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            AuditApplicationService auditService,
            MateOneProperties properties,
            org.springframework.core.env.Environment environment
    ) {
        String rawAdmins = properties.getSecurity() != null
                ? properties.getSecurity().getBootstrapAdminUsernames()
                : "";
        java.util.Set<String> bootstrapAdmins = java.util.Arrays.stream(
                        (rawAdmins == null ? "" : rawAdmins).split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .map(s -> s.toLowerCase(java.util.Locale.ROOT))
                .collect(java.util.stream.Collectors.toUnmodifiableSet());
        String[] activeProfiles = environment != null ? environment.getActiveProfiles() : new String[0];
        var policy = new AuthApplicationService.AuthPolicyConfig(
                bootstrapAdmins,
                properties.getSecurity() != null ? properties.getSecurity().getLoginMaxFailedAttempts() : 5,
                properties.getSecurity() != null ? properties.getSecurity().getLoginLockoutSeconds() : 900L,
                properties.isExposeResetTokenInDev(activeProfiles),
                properties.getJwt() != null ? properties.getJwt().getRefreshTtlSeconds() : 2_592_000L
        );
        return new AuthApplicationService(
                accountRepository,
                deviceRepository,
                appearanceRepository,
                passwordHasher,
                tokenIssuer,
                refreshTokenRepository,
                passwordResetTokenRepository,
                auditService,
                policy
        );
    }

    @Bean
    public AppearanceApplicationService appearanceApplicationService(
            AppearancePreferenceRepository appearanceRepository
    ) {
        return new AppearanceApplicationService(appearanceRepository);
    }

    @Bean
    public ModelAccessApplicationService modelAccessApplicationService(
            CustomProviderRepository providerRepo,
            SubscriptionAccountRepository subscriptionRepo,
            ModelFavoriteRepository favoriteRepo,
            DailyModelUsageRepository usageRepo,
            SecretVaultPort secretVault,
            LlmBridgePort llmBridge,
            AgentHarnessPort harnessPort
    ) {
        return new ModelAccessApplicationService(
                providerRepo,
                subscriptionRepo,
                favoriteRepo,
                usageRepo,
                secretVault,
                llmBridge,
                harnessPort
        );
    }

    @Bean
    public SaasBillingApplicationService saasBillingApplicationService(
            BillingRepository billingRepo,
            DailyModelUsageRepository usageRepo,
            SecretVaultPort secretVault,
            MateOneProperties properties,
            ModelUpstreamChannelRepository channelRepo,
            ModelDistributionPolicyRepository policyRepo,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider,
            ObjectProvider<CloudLlmProxyPort> cloudLlmProxyProvider
    ) {
        return new SaasBillingApplicationService(
                billingRepo,
                usageRepo,
                secretVault,
                properties.getSaasCloud().getDemoGrantUsdMicros(),
                channelRepo,
                policyRepo,
                eventPublisherProvider.getIfAvailable(),
                cloudLlmProxyProvider.getIfAvailable()
        );
    }

    @Bean
    public HarnessCapabilityApplicationService harnessCapabilityApplicationService(
            HarnessCapabilityBundleRepository bundleRepo,
            DeviceControlRepository deviceControlRepo,
            DeviceRepository deviceRepo,
            SkillRepository skillRepo,
            TenantRepository tenantRepo,
            EnterpriseJsonCodecPort jsonCodec,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider,
            ObjectProvider<AuditApplicationService> auditServiceProvider
    ) {
        return new HarnessCapabilityApplicationService(
                bundleRepo,
                deviceControlRepo,
                deviceRepo,
                skillRepo,
                tenantRepo,
                jsonCodec,
                eventPublisherProvider.getIfAvailable(),
                auditServiceProvider.getIfAvailable()
        );
    }

    @Bean
    public CloudAuthApplicationService cloudAuthApplicationService(
            AuthApplicationService authService,
            AccountRepository accountRepository,
            AppearancePreferenceRepository appearanceRepository,
            PasswordHasherPort passwordHasher,
            TenantRepository tenantRepository,
            vip.mate.mateone.domain.identity.AuthVerificationCodeRepository otpRepository,
            vip.mate.mateone.domain.identity.QrLoginHandoffRepository qrRepository,
            vip.mate.mateone.domain.identity.SsoConnectionRepository ssoRepository,
            AuditApplicationService auditService,
            MateOneProperties properties,
            org.springframework.core.env.Environment environment
    ) {
        String[] activeProfiles = environment != null ? environment.getActiveProfiles() : new String[0];
        var cloud = properties.getCloud() != null ? properties.getCloud() : new MateOneProperties.Cloud();
        var policy = new CloudAuthApplicationService.CloudAuthPolicy(
                cloud.getRegion(),
                cloud.getMinClientVersion(),
                properties.getSecurity() == null || properties.getSecurity().isLocalSkipEnabled(),
                cloud.isSsoEnabled(),
                properties.isExposeResetTokenInDev(activeProfiles),
                cloud.getQrHandoffTtlSeconds(),
                cloud.getOtpTtlSeconds(),
                cloud.getOtpCooldownSeconds()
        );
        return new CloudAuthApplicationService(
                authService,
                accountRepository,
                appearanceRepository,
                passwordHasher,
                tenantRepository,
                otpRepository,
                qrRepository,
                ssoRepository,
                auditService,
                policy
        );
    }

    @Bean
    public ClientReleaseControlApplicationService clientReleaseControlApplicationService(
            vip.mate.mateone.domain.release.CloudFeatureFlagRepository flagRepository,
            vip.mate.mateone.domain.release.ClientReleaseRepository releaseRepository,
            AuditApplicationService auditService
    ) {
        return new ClientReleaseControlApplicationService(flagRepository, releaseRepository, auditService);
    }

    @Bean
    public CloudModelGatewayApplicationService cloudModelGatewayApplicationService(
            BillingRepository billingRepo,
            ModelUpstreamChannelRepository channelRepo,
            ModelDistributionPolicyRepository policyRepo,
            DailyModelUsageRepository usageRepo,
            AccountRepository accountRepo,
            SaasBillingApplicationService saasBilling,
            EnterpriseGovernanceApplicationService governanceService,
            SecretVaultPort secretVault,
            CloudLlmProxyPort proxyPort,
            ObjectProvider<AuditApplicationService> auditServiceProvider,
            ObjectProvider<HarnessCapabilityApplicationService> harnessCapabilityServiceProvider,
            ObjectProvider<ClientReleaseControlApplicationService> releaseControlServiceProvider,
            MateOneProperties properties
    ) {
        var cloud = properties.getCloud() != null ? properties.getCloud() : new MateOneProperties.Cloud();
        var defaults = new CloudModelGatewayApplicationService.CloudBootstrapDefaults(
                cloud.getRegion(),
                cloud.getMinClientVersion(),
                cloud.getRelayEndpoints()
        );
        return new CloudModelGatewayApplicationService(
                billingRepo,
                channelRepo,
                policyRepo,
                usageRepo,
                accountRepo,
                saasBilling,
                governanceService,
                secretVault,
                proxyPort,
                auditServiceProvider.getIfAvailable(),
                harnessCapabilityServiceProvider.getIfAvailable(),
                releaseControlServiceProvider.getIfAvailable(),
                defaults
        );
    }

    @Bean
    public SessionApplicationService sessionApplicationService(
            AgentSessionRepository sessionRepo,
            SessionMessageRepository messageRepo,
            AgentHandoffRepository handoffRepo,
            TaskTagRepository tagRepo,
            SessionShareRepository shareRepo,
            AgentHarnessPort harnessPort,
            CustomProviderRepository providerRepo,
            SecretVaultPort secretVault,
            LlmBridgePort llmBridge,
            SaasBillingApplicationService saasBilling
    ) {
        return new SessionApplicationService(
                sessionRepo, messageRepo, handoffRepo, tagRepo, shareRepo, harnessPort,
                providerRepo, secretVault, llmBridge, saasBilling
        );
    }

    @Bean
    public BotApplicationService botApplicationService(BotProfileRepository botRepo) {
        return new BotApplicationService(botRepo);
    }

    @Bean
    public BotGroupApplicationService botGroupApplicationService(BotGroupRepository groupRepo) {
        return new BotGroupApplicationService(groupRepo);
    }

    @Bean
    public PreferencesApplicationService preferencesApplicationService(
            AccountRepository accountRepo,
            AppearancePreferenceRepository appearanceRepo,
            AgentSessionRepository sessionRepo
    ) {
        return new PreferencesApplicationService(accountRepo, appearanceRepo, sessionRepo);
    }

    @Bean
    public DeviceApplicationService deviceApplicationService(
            DeviceRepository deviceRepo,
            SshHostRepository sshHostRepo,
            CloudComputerRepository cloudRepo,
            SecretVaultPort secretVault
    ) {
        return new DeviceApplicationService(deviceRepo, sshHostRepo, cloudRepo, secretVault);
    }

    @Bean
    public OrcaApplicationService orcaApplicationService(
            OrcaRepository orcaRepo,
            OrcaTopologyCodecPort topologyCodec
    ) {
        return new OrcaApplicationService(orcaRepo, topologyCodec);
    }

    @Bean
    public PrFollowupApplicationService prFollowupApplicationService(
            PrFollowupRepository prRepo,
            AgentSessionRepository sessionRepo,
            OrcaRepository orcaRepo,
            GitHostingPort gitHosting
    ) {
        return new PrFollowupApplicationService(prRepo, sessionRepo, orcaRepo, gitHosting);
    }

    @Bean
    public SubagentApplicationService subagentApplicationService(
            SubagentRunRepository subagentRepo,
            AgentSessionRepository sessionRepo
    ) {
        return new SubagentApplicationService(subagentRepo, sessionRepo);
    }

    @Bean
    public SchedulerApplicationService schedulerApplicationService(
            ScheduleRepository scheduleRepo,
            SessionApplicationService sessionService,
            WorkspaceFilePort workspaceFilePort
    ) {
        return new SchedulerApplicationService(scheduleRepo, sessionService, workspaceFilePort);
    }

    @Bean
    public GoalApplicationService goalApplicationService(SessionGoalRepository goalRepo) {
        return new GoalApplicationService(goalRepo);
    }

    @Bean
    public MemoryApplicationService memoryApplicationService(
            MemoryEntryRepository memoryRepo,
            MemoryEdgeRepository edgeRepo,
            SessionMessageRepository messageRepo
    ) {
        return new MemoryApplicationService(memoryRepo, edgeRepo, messageRepo);
    }

    @Bean
    public ImGatewayApplicationService imGatewayApplicationService(
            ImGatewayRepository imRepo,
            SecretVaultPort secretVault,
            java.util.List<ImTransportPort> transports
    ) {
        return new ImGatewayApplicationService(imRepo, secretVault, transports);
    }

    @Bean
    public MarketplaceApplicationService marketplaceApplicationService(
            SkillRepository skillRepository,
            PluginRepository pluginRepository,
            CustomMcpServerRepository mcpServerRepository,
            GhostCardRepository ghostCardRepository,
            McpAppViewStateRepository viewStateRepository,
            SecretVaultPort secretVault,
            vip.mate.mateone.application.port.OpenSourceCatalogPort openSourceCatalogPort
    ) {
        return new MarketplaceApplicationService(
                skillRepository,
                pluginRepository,
                mcpServerRepository,
                ghostCardRepository,
                viewStateRepository,
                secretVault,
                openSourceCatalogPort
        );
    }

    @Bean
    public MediaApplicationService mediaApplicationService(MediaBlobRepository blobRepository) {
        return new MediaApplicationService(blobRepository);
    }

    @Bean
    public TenantApplicationService tenantApplicationService(
            TenantRepository tenantRepository,
            ScopedApiKeyRepository apiKeyRepository
    ) {
        return new TenantApplicationService(tenantRepository, apiKeyRepository);
    }

    @Bean
    public EnterpriseTenantAccessGuard enterpriseTenantAccessGuard(
            TenantRepository tenantRepository
    ) {
        return new EnterpriseTenantAccessGuard(tenantRepository);
    }

    @Bean
    public EnterpriseGovernanceApplicationService enterpriseGovernanceApplicationService(
            EnterpriseStateRepository enterpriseStateRepository,
            EnterpriseJsonCodecPort jsonCodec,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider
    ) {
        return new EnterpriseGovernanceApplicationService(
                enterpriseStateRepository,
                jsonCodec,
                eventPublisherProvider.getIfAvailable()
        );
    }

    @Bean
    public EnterpriseAutomationApplicationService enterpriseAutomationApplicationService(
            EnterpriseStateRepository enterpriseStateRepository,
            ImGatewayApplicationService imGatewayService,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider
    ) {
        return new EnterpriseAutomationApplicationService(
                enterpriseStateRepository,
                imGatewayService,
                eventPublisherProvider.getIfAvailable()
        );
    }

    @Bean
    public ComputeOffloadApplicationService computeOffloadApplicationService(
            EnterpriseStateRepository enterpriseStateRepository,
            ObjectProvider<ComputeOffloadExecutorPort> executorProvider,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider
    ) {
        return new ComputeOffloadApplicationService(
                enterpriseStateRepository,
                executorProvider.getIfAvailable(),
                eventPublisherProvider.getIfAvailable()
        );
    }

    @Bean
    public ExecutiveRoiApplicationService executiveRoiApplicationService(
            EnterpriseGovernanceApplicationService governanceService,
            EnterpriseAutomationApplicationService automationService,
            ComputeOffloadApplicationService offloadService,
            EnterpriseStateRepository enterpriseStateRepository,
            TenantRepository tenantRepository,
            DailyModelUsageRepository usageRepository,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider
    ) {
        return new ExecutiveRoiApplicationService(
                governanceService,
                automationService,
                offloadService,
                enterpriseStateRepository,
                tenantRepository,
                usageRepository,
                eventPublisherProvider.getIfAvailable()
        );
    }

    @Bean
    public AuditApplicationService auditApplicationService(SecurityAuditLogRepository auditRepository) {
        return new AuditApplicationService(auditRepository);
    }

    @Bean
    public WorkflowApplicationService workflowApplicationService(
            WorkflowRepository workflowRepository,
            WorkflowDefinitionCodecPort codec
    ) {
        return new WorkflowApplicationService(workflowRepository, codec);
    }

    @Bean
    public vip.mate.mateone.application.notification.NotificationApplicationService notificationApplicationService(
            vip.mate.mateone.domain.notification.NotificationRepository notificationRepository,
            ObjectProvider<vip.mate.mateone.application.port.PushNotificationPort> pushPortProvider,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider
    ) {
        return new vip.mate.mateone.application.notification.NotificationApplicationService(
                notificationRepository,
                pushPortProvider.getIfAvailable(),
                eventPublisherProvider.getIfAvailable()
        );
    }

    @Bean
    public vip.mate.mateone.application.billing.BillingCommerceApplicationService billingCommerceApplicationService(
            vip.mate.mateone.domain.billing.BillingCommerceRepository commerceRepository,
            BillingRepository billingRepository,
            DailyModelUsageRepository usageRepository,
            SaasBillingApplicationService saasBilling,
            ObjectProvider<vip.mate.mateone.application.notification.NotificationApplicationService> notificationServiceProvider,
            ObjectProvider<AuditApplicationService> auditServiceProvider,
            MateOneProperties properties
    ) {
        var b = properties.getBilling() != null ? properties.getBilling() : new MateOneProperties.Billing();
        var policy = new vip.mate.mateone.application.billing.BillingCommerceApplicationService.BillingCommercePolicy(
                b.getWebhookSecret(),
                b.getCheckoutBaseUrl(),
                b.getOrderTtlSeconds()
        );
        return new vip.mate.mateone.application.billing.BillingCommerceApplicationService(
                commerceRepository,
                billingRepository,
                usageRepository,
                saasBilling,
                notificationServiceProvider.getIfAvailable(),
                auditServiceProvider.getIfAvailable(),
                policy
        );
    }

    @Bean
    public vip.mate.mateone.application.sharing.CloudSharingApplicationService cloudSharingApplicationService(
            vip.mate.mateone.domain.sharing.CloudSharingRepository sharingRepository,
            ObjectProvider<AuditApplicationService> auditServiceProvider,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider,
            MateOneProperties properties
    ) {
        var s = properties.getSharing() != null ? properties.getSharing() : new MateOneProperties.Sharing();
        var policy = new vip.mate.mateone.application.sharing.CloudSharingApplicationService.SharingPolicy(
                s.getShareBaseUrl(),
                s.getDefaultTtlSeconds()
        );
        return new vip.mate.mateone.application.sharing.CloudSharingApplicationService(
                sharingRepository,
                auditServiceProvider.getIfAvailable(),
                eventPublisherProvider.getIfAvailable(),
                policy
        );
    }

    @Bean
    public vip.mate.mateone.application.im.OfficialImRoutingApplicationService officialImRoutingApplicationService(
            vip.mate.mateone.domain.im.OfficialImRoutingRepository routingRepository,
            DeviceRepository deviceRepository,
            DeviceControlRepository deviceControlRepository,
            vip.mate.mateone.domain.sharing.CloudSharingRepository sharingRepository,
            ObjectProvider<vip.mate.mateone.application.notification.NotificationApplicationService> notificationServiceProvider,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider,
            ObjectProvider<AuditApplicationService> auditServiceProvider,
            MateOneProperties properties
    ) {
        var im = properties.getIm() != null ? properties.getIm() : new MateOneProperties.Im();
        var policy = new vip.mate.mateone.application.im.OfficialImRoutingApplicationService.OfficialImPolicy(
                im.getOfficialWebhookSecret(),
                im.getCommandTtlSeconds()
        );
        return new vip.mate.mateone.application.im.OfficialImRoutingApplicationService(
                routingRepository,
                deviceRepository,
                deviceControlRepository,
                sharingRepository,
                notificationServiceProvider.getIfAvailable(),
                eventPublisherProvider.getIfAvailable(),
                auditServiceProvider.getIfAvailable(),
                policy
        );
    }

    @Bean
    public vip.mate.mateone.application.publishing.CloudPublishingApplicationService cloudPublishingApplicationService(
            vip.mate.mateone.domain.publishing.CloudPublishingRepository publishingRepository,
            DeviceRepository deviceRepository,
            TenantRepository tenantRepository,
            ObjectProvider<AuditApplicationService> auditServiceProvider,
            ObjectProvider<RealtimeEventPublisherPort> eventPublisherProvider,
            MateOneProperties properties
    ) {
        var pub = properties.getPublishing() != null ? properties.getPublishing() : new MateOneProperties.Publishing();
        var relayEndpoint = (properties.getRust() != null && properties.getRust().getRelayUrl() != null)
                ? properties.getRust().getRelayUrl()
                : "http://127.0.0.1:8083";
        var policy = new vip.mate.mateone.application.publishing.CloudPublishingApplicationService.PublishingPolicy(
                pub.getPublicBaseUrl(),
                relayEndpoint,
                pub.getRelaySigningSecret(),
                pub.getRelayTokenTtlSeconds(),
                pub.getMaxArtifactBytes()
        );
        return new vip.mate.mateone.application.publishing.CloudPublishingApplicationService(
                publishingRepository,
                deviceRepository,
                tenantRepository,
                auditServiceProvider.getIfAvailable(),
                eventPublisherProvider.getIfAvailable(),
                policy
        );
    }

    @Bean
    public vip.mate.mateone.application.ops.CloudOpsApplicationService cloudOpsApplicationService(
            vip.mate.mateone.domain.ops.CloudOpsRepository opsRepository,
            BillingRepository billingRepository,
            SaasBillingApplicationService saasBilling,
            ObjectProvider<AuditApplicationService> auditServiceProvider
    ) {
        return new vip.mate.mateone.application.ops.CloudOpsApplicationService(
                opsRepository,
                billingRepository,
                saasBilling,
                auditServiceProvider.getIfAvailable()
        );
    }
}
