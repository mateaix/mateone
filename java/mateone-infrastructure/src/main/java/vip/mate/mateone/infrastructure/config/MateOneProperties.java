package vip.mate.mateone.infrastructure.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "mateone")
public class MateOneProperties {

    private Jwt jwt = new Jwt();
    private Crypto crypto = new Crypto();
    private Rust rust = new Rust();
    private Deployment deployment = new Deployment();
    private Cors cors = new Cors();
    private Security security = new Security();
    private SaasCloud saasCloud = new SaasCloud();
    private Cloud cloud = new Cloud();
    private Billing billing = new Billing();
    private Im im = new Im();
    private Sharing sharing = new Sharing();
    private Publishing publishing = new Publishing();

    public Jwt getJwt() { return jwt; }
    public void setJwt(Jwt jwt) { this.jwt = jwt; }
    public Crypto getCrypto() { return crypto; }
    public void setCrypto(Crypto crypto) { this.crypto = crypto; }
    public Rust getRust() { return rust; }
    public void setRust(Rust rust) { this.rust = rust; }
    public Deployment getDeployment() { return deployment; }
    public void setDeployment(Deployment deployment) { this.deployment = deployment; }
    public Cors getCors() { return cors; }
    public void setCors(Cors cors) { this.cors = cors; }
    public Security getSecurity() { return security; }
    public void setSecurity(Security security) { this.security = security; }
    public SaasCloud getSaasCloud() { return saasCloud; }
    public void setSaasCloud(SaasCloud saasCloud) { this.saasCloud = saasCloud; }
    public Cloud getCloud() { return cloud; }
    public void setCloud(Cloud cloud) { this.cloud = cloud; }
    public Billing getBilling() { return billing; }
    public void setBilling(Billing billing) { this.billing = billing; }
    public Im getIm() { return im; }
    public void setIm(Im im) { this.im = im; }
    public Sharing getSharing() { return sharing; }
    public void setSharing(Sharing sharing) { this.sharing = sharing; }
    public Publishing getPublishing() { return publishing; }
    public void setPublishing(Publishing publishing) { this.publishing = publishing; }

    public static class Jwt {
        private String secret = "mateone-dev-jwt-secret-change-in-production-256bit-key!";
        private long accessTtlSeconds = 86400;
        private long refreshTtlSeconds = 2592000;

        public String getSecret() { return secret; }
        public void setSecret(String secret) { this.secret = secret; }
        public long getAccessTtlSeconds() { return accessTtlSeconds; }
        public void setAccessTtlSeconds(long accessTtlSeconds) { this.accessTtlSeconds = accessTtlSeconds; }
        public long getRefreshTtlSeconds() { return refreshTtlSeconds; }
        public void setRefreshTtlSeconds(long refreshTtlSeconds) { this.refreshTtlSeconds = refreshTtlSeconds; }
    }

    public static class Crypto {
        private String masterKey = "mateone-dev-aes256-master-key-change-prod";

        public String getMasterKey() { return masterKey; }
        public void setMasterKey(String masterKey) { this.masterKey = masterKey; }
    }

    public static class Rust {
        private String bridgeUrl = "http://127.0.0.1:8081";
        private String runtimeUrl = "http://127.0.0.1:8082";
        private String relayUrl = "http://127.0.0.1:8083";
        private String mcpUrl = "http://127.0.0.1:8084";

        public String getBridgeUrl() { return bridgeUrl; }
        public void setBridgeUrl(String bridgeUrl) { this.bridgeUrl = bridgeUrl; }
        public String getRuntimeUrl() { return runtimeUrl; }
        public void setRuntimeUrl(String runtimeUrl) { this.runtimeUrl = runtimeUrl; }
        public String getRelayUrl() { return relayUrl; }
        public void setRelayUrl(String relayUrl) { this.relayUrl = relayUrl; }
        public String getMcpUrl() { return mcpUrl; }
        public void setMcpUrl(String mcpUrl) { this.mcpUrl = mcpUrl; }
    }

    public static class Deployment {
        private String mode = "all-in-one";

        public String getMode() { return mode; }
        public void setMode(String mode) { this.mode = mode; }
    }

    public static class Cors {
        private String allowedOriginPatterns = "*";

        public String getAllowedOriginPatterns() { return allowedOriginPatterns; }
        public void setAllowedOriginPatterns(String allowedOriginPatterns) { this.allowedOriginPatterns = allowedOriginPatterns; }
    }

    public boolean isBackendMode() {
        return deployment != null && deployment.getMode() != null
                && "backend".equalsIgnoreCase(deployment.getMode().trim());
    }

    public boolean isDemoSelfRechargeAllowed() {
        if (security != null && security.getAllowDemoSelfRecharge() != null) {
            return security.getAllowDemoSelfRecharge();
        }
        return !isBackendMode();
    }

    public boolean isLocalWorkspaceFallbackAllowed(String[] activeProfiles) {
        if (security != null && security.getAllowLocalWorkspaceFallback() != null) {
            return security.getAllowLocalWorkspaceFallback();
        }
        return !isBackendMode() && !hasProdProfile(activeProfiles);
    }

    public boolean isExposeResetTokenInDev(String[] activeProfiles) {
        if (security != null && security.getExposeResetTokenInDev() != null) {
            return security.getExposeResetTokenInDev();
        }
        return !isBackendMode() && !hasProdProfile(activeProfiles);
    }

    private static boolean hasProdProfile(String[] activeProfiles) {
        if (activeProfiles == null) {
            return false;
        }
        for (String profile : activeProfiles) {
            if (profile == null) continue;
            String norm = profile.trim().toLowerCase(java.util.Locale.ROOT);
            if ("prod".equals(norm) || "production".equals(norm)) {
                return true;
            }
        }
        return false;
    }

    public static class Security {
        private boolean localSkipEnabled = true;
        private Boolean allowDemoSelfRecharge;
        private Boolean allowLocalWorkspaceFallback;
        private Boolean exposeResetTokenInDev;
        private String bootstrapAdminUsernames = "";
        private double authRateLimitCapacity = 20.0;
        private double authRateLimitRefillPerSecond = 0.5;
        private int loginMaxFailedAttempts = 5;
        private long loginLockoutSeconds = 900L;

        public boolean isLocalSkipEnabled() { return localSkipEnabled; }
        public void setLocalSkipEnabled(boolean localSkipEnabled) { this.localSkipEnabled = localSkipEnabled; }
        public Boolean getAllowDemoSelfRecharge() { return allowDemoSelfRecharge; }
        public void setAllowDemoSelfRecharge(Boolean allowDemoSelfRecharge) { this.allowDemoSelfRecharge = allowDemoSelfRecharge; }
        public Boolean getAllowLocalWorkspaceFallback() { return allowLocalWorkspaceFallback; }
        public void setAllowLocalWorkspaceFallback(Boolean allowLocalWorkspaceFallback) { this.allowLocalWorkspaceFallback = allowLocalWorkspaceFallback; }
        public Boolean getExposeResetTokenInDev() { return exposeResetTokenInDev; }
        public void setExposeResetTokenInDev(Boolean exposeResetTokenInDev) { this.exposeResetTokenInDev = exposeResetTokenInDev; }
        public String getBootstrapAdminUsernames() { return bootstrapAdminUsernames; }
        public void setBootstrapAdminUsernames(String bootstrapAdminUsernames) { this.bootstrapAdminUsernames = bootstrapAdminUsernames; }
        public double getAuthRateLimitCapacity() { return authRateLimitCapacity; }
        public void setAuthRateLimitCapacity(double authRateLimitCapacity) { this.authRateLimitCapacity = authRateLimitCapacity; }
        public double getAuthRateLimitRefillPerSecond() { return authRateLimitRefillPerSecond; }
        public void setAuthRateLimitRefillPerSecond(double authRateLimitRefillPerSecond) { this.authRateLimitRefillPerSecond = authRateLimitRefillPerSecond; }
        public int getLoginMaxFailedAttempts() { return loginMaxFailedAttempts; }
        public void setLoginMaxFailedAttempts(int loginMaxFailedAttempts) { this.loginMaxFailedAttempts = loginMaxFailedAttempts; }
        public long getLoginLockoutSeconds() { return loginLockoutSeconds; }
        public void setLoginLockoutSeconds(long loginLockoutSeconds) { this.loginLockoutSeconds = loginLockoutSeconds; }
    }

    public static class SaasCloud {
        private long demoGrantUsdMicros = 5_000_000L;
        private String openaiBaseUrl = "https://api.openai.com/v1";
        private String openaiApiKey = "";
        private String anthropicBaseUrl = "https://api.anthropic.com";
        private String anthropicApiKey = "";
        private String deepseekBaseUrl = "https://api.deepseek.com/v1";
        private String deepseekApiKey = "";
        private String geminiBaseUrl = "https://generativelanguage.googleapis.com/v1beta/openai";
        private String geminiApiKey = "";

        public long getDemoGrantUsdMicros() { return demoGrantUsdMicros; }
        public void setDemoGrantUsdMicros(long demoGrantUsdMicros) { this.demoGrantUsdMicros = demoGrantUsdMicros; }
        public String getOpenaiBaseUrl() { return openaiBaseUrl; }
        public void setOpenaiBaseUrl(String openaiBaseUrl) { this.openaiBaseUrl = openaiBaseUrl; }
        public String getOpenaiApiKey() { return openaiApiKey; }
        public void setOpenaiApiKey(String openaiApiKey) { this.openaiApiKey = openaiApiKey; }
        public String getAnthropicBaseUrl() { return anthropicBaseUrl; }
        public void setAnthropicBaseUrl(String anthropicBaseUrl) { this.anthropicBaseUrl = anthropicBaseUrl; }
        public String getAnthropicApiKey() { return anthropicApiKey; }
        public void setAnthropicApiKey(String anthropicApiKey) { this.anthropicApiKey = anthropicApiKey; }
        public String getDeepseekBaseUrl() { return deepseekBaseUrl; }
        public void setDeepseekBaseUrl(String deepseekBaseUrl) { this.deepseekBaseUrl = deepseekBaseUrl; }
        public String getDeepseekApiKey() { return deepseekApiKey; }
        public void setDeepseekApiKey(String deepseekApiKey) { this.deepseekApiKey = deepseekApiKey; }
        public String getGeminiBaseUrl() { return geminiBaseUrl; }
        public void setGeminiBaseUrl(String geminiBaseUrl) { this.geminiBaseUrl = geminiBaseUrl; }
        public String getGeminiApiKey() { return geminiApiKey; }
        public void setGeminiApiKey(String geminiApiKey) { this.geminiApiKey = geminiApiKey; }
    }

    public static class Cloud {
        private String region = "cn";
        private String minClientVersion = "0.3.0";
        private java.util.List<String> relayEndpoints = java.util.List.of("http://127.0.0.1:8083");
        private boolean ssoEnabled = true;
        private long qrHandoffTtlSeconds = 300L;
        private long otpTtlSeconds = 300L;
        private long otpCooldownSeconds = 30L;

        public String getRegion() { return region; }
        public void setRegion(String region) { this.region = region; }
        public String getMinClientVersion() { return minClientVersion; }
        public void setMinClientVersion(String minClientVersion) { this.minClientVersion = minClientVersion; }
        public java.util.List<String> getRelayEndpoints() { return relayEndpoints; }
        public void setRelayEndpoints(java.util.List<String> relayEndpoints) { this.relayEndpoints = relayEndpoints; }
        public boolean isSsoEnabled() { return ssoEnabled; }
        public void setSsoEnabled(boolean ssoEnabled) { this.ssoEnabled = ssoEnabled; }
        public long getQrHandoffTtlSeconds() { return qrHandoffTtlSeconds; }
        public void setQrHandoffTtlSeconds(long qrHandoffTtlSeconds) { this.qrHandoffTtlSeconds = qrHandoffTtlSeconds; }
        public long getOtpTtlSeconds() { return otpTtlSeconds; }
        public void setOtpTtlSeconds(long otpTtlSeconds) { this.otpTtlSeconds = otpTtlSeconds; }
        public long getOtpCooldownSeconds() { return otpCooldownSeconds; }
        public void setOtpCooldownSeconds(long otpCooldownSeconds) { this.otpCooldownSeconds = otpCooldownSeconds; }
    }

    public static class Billing {
        private String webhookSecret = "mateone-dev-billing-webhook-secret-change-prod";
        private String checkoutBaseUrl = "https://pay.mate.vip/checkout";
        private long orderTtlSeconds = 1800L;

        public String getWebhookSecret() { return webhookSecret; }
        public void setWebhookSecret(String webhookSecret) { this.webhookSecret = webhookSecret; }
        public String getCheckoutBaseUrl() { return checkoutBaseUrl; }
        public void setCheckoutBaseUrl(String checkoutBaseUrl) { this.checkoutBaseUrl = checkoutBaseUrl; }
        public long getOrderTtlSeconds() { return orderTtlSeconds; }
        public void setOrderTtlSeconds(long orderTtlSeconds) { this.orderTtlSeconds = orderTtlSeconds; }
    }

    public static class Im {
        private String officialWebhookSecret = "mateone-dev-im-webhook-secret-change-prod";
        private long commandTtlSeconds = 300L;

        public String getOfficialWebhookSecret() { return officialWebhookSecret; }
        public void setOfficialWebhookSecret(String officialWebhookSecret) { this.officialWebhookSecret = officialWebhookSecret; }
        public long getCommandTtlSeconds() { return commandTtlSeconds; }
        public void setCommandTtlSeconds(long commandTtlSeconds) { this.commandTtlSeconds = commandTtlSeconds; }
    }

    public static class Sharing {
        private String shareBaseUrl = "https://app.mate.vip/share";
        private long defaultTtlSeconds = 604800L;

        public String getShareBaseUrl() { return shareBaseUrl; }
        public void setShareBaseUrl(String shareBaseUrl) { this.shareBaseUrl = shareBaseUrl; }
        public long getDefaultTtlSeconds() { return defaultTtlSeconds; }
        public void setDefaultTtlSeconds(long defaultTtlSeconds) { this.defaultTtlSeconds = defaultTtlSeconds; }
    }

    public static class Publishing {
        private String publicBaseUrl = "https://artifacts.mate.vip/p";
        private String relaySigningSecret = "mateone-dev-relay-signing-secret-change-prod";
        private long relayTokenTtlSeconds = 3600L;
        private int maxArtifactBytes = 2_097_152;

        public String getPublicBaseUrl() { return publicBaseUrl; }
        public void setPublicBaseUrl(String publicBaseUrl) { this.publicBaseUrl = publicBaseUrl; }
        public String getRelaySigningSecret() { return relaySigningSecret; }
        public void setRelaySigningSecret(String relaySigningSecret) { this.relaySigningSecret = relaySigningSecret; }
        public long getRelayTokenTtlSeconds() { return relayTokenTtlSeconds; }
        public void setRelayTokenTtlSeconds(long relayTokenTtlSeconds) { this.relayTokenTtlSeconds = relayTokenTtlSeconds; }
        public int getMaxArtifactBytes() { return maxArtifactBytes; }
        public void setMaxArtifactBytes(int maxArtifactBytes) { this.maxArtifactBytes = maxArtifactBytes; }
    }
}
