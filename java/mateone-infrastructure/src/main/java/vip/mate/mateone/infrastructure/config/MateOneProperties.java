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

    public static class Security {
        private boolean localSkipEnabled = true;

        public boolean isLocalSkipEnabled() { return localSkipEnabled; }
        public void setLocalSkipEnabled(boolean localSkipEnabled) { this.localSkipEnabled = localSkipEnabled; }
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
}
