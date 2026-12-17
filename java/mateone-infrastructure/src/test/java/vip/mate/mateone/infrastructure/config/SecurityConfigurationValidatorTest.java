package vip.mate.mateone.infrastructure.config;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class SecurityConfigurationValidatorTest {

    private static final String STRONG_JWT = "0123456789abcdef0123456789abcdef_strong_jwt";
    private static final String STRONG_CRYPTO = "abcdef0123456789abcdef0123456789_strong_aes";

    @Test
    void localAllInOneModeWarnsWithoutBlockingDefaultDevSecrets() {
        assertFalse(SecurityConfigurationValidator.evaluateStrictMode(
            new String[] { "test" },
            "all-in-one",
            false
        ));
        assertDoesNotThrow(() -> SecurityConfigurationValidator.validateSecrets(
            false,
            false,
            "mateone-dev-jwt-secret-change-in-production-256bit-key!",
            "mateone-dev-aes256-master-key-change-prod"
        ));
    }

    @Test
    void backendModeRejectsDefaultPlaceholderSecrets() {
        assertTrue(SecurityConfigurationValidator.evaluateStrictMode(
            new String[] { "postgres" },
            "backend",
            false
        ));
        assertThrows(
            IllegalStateException.class,
            () -> SecurityConfigurationValidator.validateSecrets(
                true,
                false,
                "mateone-prod-change-jwt-secret-256bit-key!",
                STRONG_CRYPTO
            )
        );
    }

    @Test
    void prodProfileRejectsShortOrChangeMeSecrets() {
        assertTrue(SecurityConfigurationValidator.evaluateStrictMode(
            new String[] { "prod" },
            "all-in-one",
            false
        ));
        assertThrows(
            IllegalStateException.class,
            () -> SecurityConfigurationValidator.validateSecrets(
                true,
                false,
                "too-short",
                STRONG_CRYPTO
            )
        );
        assertThrows(
            IllegalStateException.class,
            () -> SecurityConfigurationValidator.validateSecrets(
                true,
                false,
                STRONG_JWT,
                "change-me-aes256-master-key-32ch"
            )
        );
    }

    @Test
    void strongSecretsPassInStrictMode() {
        assertDoesNotThrow(() -> SecurityConfigurationValidator.validateSecrets(
            true,
            false,
            STRONG_JWT,
            STRONG_CRYPTO
        ));
    }

    @Test
    void explicitEscapeHatchAllowsDevSecretsWhenRequested() {
        assertDoesNotThrow(() -> SecurityConfigurationValidator.validateSecrets(
            true,
            true,
            "mateone-dev-jwt-secret-change-in-production-256bit-key!",
            "mateone-dev-aes256-master-key-change-prod"
        ));
    }

    @Test
    void readsBothSpringPropertiesAndFlatEnvironmentFlags() {
        assertTrue(SecurityConfigurationValidator.readBooleanFlag(
            key -> "MATEONE_ALLOW_INSECURE_DEV_SECRETS".equals(key) ? "true" : null,
            "mateone.security.allow-insecure-dev-secrets",
            "MATEONE_ALLOW_INSECURE_DEV_SECRETS"
        ));
        assertTrue(SecurityConfigurationValidator.readBooleanFlag(
            key -> "MATEONE_REQUIRE_SECURE_SECRETS".equals(key) ? " true " : null,
            "mateone.security.require-secure-secrets",
            "MATEONE_REQUIRE_SECURE_SECRETS"
        ));
        assertFalse(SecurityConfigurationValidator.readBooleanFlag(
            key -> null,
            "mateone.security.require-secure-secrets",
            "MATEONE_REQUIRE_SECURE_SECRETS"
        ));
    }
}
