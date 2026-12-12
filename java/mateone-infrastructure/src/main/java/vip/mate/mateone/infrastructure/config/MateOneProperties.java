package vip.mate.mateone.infrastructure.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "mateone")
public class MateOneProperties {

    private Jwt jwt = new Jwt();
    private Crypto crypto = new Crypto();
    private Rust rust = new Rust();

    public Jwt getJwt() { return jwt; }
    public void setJwt(Jwt jwt) { this.jwt = jwt; }
    public Crypto getCrypto() { return crypto; }
    public void setCrypto(Crypto crypto) { this.crypto = crypto; }
    public Rust getRust() { return rust; }
    public void setRust(Rust rust) { this.rust = rust; }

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
}
