package vip.mate.mateone.infrastructure.config;

import java.util.Locale;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Validates that JWT signing secrets and AES master keys are replaced before running
 * in production or dedicated backend deployments.
 */
@Component
public class SecurityConfigurationValidator implements InitializingBean {

    private static final Logger log = LoggerFactory.getLogger(SecurityConfigurationValidator.class);

    static final int MIN_SECRET_LENGTH = 32;

    static final Set<String> KNOWN_PLACEHOLDER_SECRETS = Set.of(
        "mateone-dev-jwt-secret-change-in-production-256bit-key!",
        "mateone-prod-change-jwt-secret-256bit-key!",
        "mateone-dev-aes256-master-key-change-prod",
        "mateone-prod-change-aes256-master-key!"
    );

    private final Environment environment;
    private final MateOneProperties properties;

    public SecurityConfigurationValidator(Environment environment, MateOneProperties properties) {
        this.environment = environment;
        this.properties = properties;
    }

    @Override
    public void afterPropertiesSet() {
        boolean strict = evaluateStrictMode(
            environment.getActiveProfiles(),
            properties.getDeployment().getMode(),
            readBooleanFlag(
                environment::getProperty,
                "mateone.security.require-secure-secrets",
                "MATEONE_REQUIRE_SECURE_SECRETS"
            )
        );
        boolean allowInsecure = readBooleanFlag(
            environment::getProperty,
            "mateone.security.allow-insecure-dev-secrets",
            "MATEONE_ALLOW_INSECURE_DEV_SECRETS"
        );
        validateSecrets(
            strict,
            allowInsecure,
            properties.getJwt().getSecret(),
            properties.getCrypto().getMasterKey()
        );
    }

    public static boolean readBooleanFlag(
        java.util.function.Function<String, String> lookup,
        String... keys
    ) {
        if (lookup == null || keys == null) {
            return false;
        }
        for (String key : keys) {
            String raw = lookup.apply(key);
            if (raw != null && !raw.isBlank()) {
                return Boolean.parseBoolean(raw.trim());
            }
        }
        return false;
    }

    public static boolean evaluateStrictMode(
        String[] activeProfiles,
        String deploymentMode,
        boolean requireSecureSecretsFlag
    ) {
        if (requireSecureSecretsFlag) {
            return true;
        }
        if (deploymentMode != null && "backend".equalsIgnoreCase(deploymentMode.trim())) {
            return true;
        }
        if (activeProfiles != null) {
            for (String profile : activeProfiles) {
                if (profile == null) {
                    continue;
                }
                String norm = profile.trim().toLowerCase(Locale.ROOT);
                if ("prod".equals(norm) || "production".equals(norm)) {
                    return true;
                }
            }
        }
        return false;
    }

    public static boolean isWeakOrPlaceholderSecret(String value) {
        if (value == null || value.isBlank()) {
            return true;
        }
        String trimmed = value.trim();
        if (trimmed.length() < MIN_SECRET_LENGTH) {
            return true;
        }
        if (KNOWN_PLACEHOLDER_SECRETS.contains(trimmed)) {
            return true;
        }
        String lower = trimmed.toLowerCase(Locale.ROOT);
        return lower.startsWith("change-me");
    }

    public static void validateSecrets(
        boolean strictMode,
        boolean allowInsecureDevSecrets,
        String jwtSecret,
        String cryptoMasterKey
    ) {
        boolean weakJwt = isWeakOrPlaceholderSecret(jwtSecret);
        boolean weakCrypto = isWeakOrPlaceholderSecret(cryptoMasterKey);
        if (!weakJwt && !weakCrypto) {
            return;
        }

        StringBuilder details = new StringBuilder();
        if (weakJwt) {
            details.append("MATEONE_JWT_SECRET (mateone.jwt.secret) ");
        }
        if (weakCrypto) {
            details.append("MATEONE_CRYPTO_KEY (mateone.crypto.master-key) ");
        }
        String message =
            "Insecure default or short (<32 chars) secret detected for: "
                + details.toString().trim()
                + ". Set strong random secrets or set MATEONE_ALLOW_INSECURE_DEV_SECRETS=true for non-production local testing.";

        if (strictMode && !allowInsecureDevSecrets) {
            throw new IllegalStateException(message);
        }
        log.warn("{}", message);
    }
}
