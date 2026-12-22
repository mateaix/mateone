package vip.mate.mateone.interfaces;

import org.junit.jupiter.api.Test;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.infrastructure.config.MateOneProperties;
import vip.mate.mateone.interfaces.rest.AuthController;
import vip.mate.mateone.interfaces.web.CorsConfig;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DesktopEnterpriseWiringBatchATest {

    @Test
    void corsOriginPatternsPreserveWildcardOrAppendTauriDesktopOrigins() {
        assertEquals(List.of("*"), CorsConfig.buildEffectiveOriginPatterns("*"));
        assertEquals(List.of("*"), CorsConfig.buildEffectiveOriginPatterns("  "));

        List<String> restricted = CorsConfig.buildEffectiveOriginPatterns("https://ai.corp.com, https://admin.corp.com");
        assertTrue(restricted.contains("https://ai.corp.com"));
        assertTrue(restricted.contains("https://admin.corp.com"));
        assertTrue(restricted.contains("tauri://localhost"));
        assertTrue(restricted.contains("http://tauri.localhost"));
        assertTrue(restricted.contains("https://tauri.localhost"));
    }

    @Test
    void authControllerBlocksLocalSkipWhenDisabledInEnterpriseMode() {
        MateOneProperties props = new MateOneProperties();
        props.getSecurity().setLocalSkipEnabled(false);

        AuthController controller = new AuthController(null, props);
        DomainException ex = assertThrows(
                DomainException.class,
                () -> controller.localSkip(new AuthController.LocalSkipRequest("Laptop", "macos"))
        );
        assertEquals(ErrorCode.FORBIDDEN, ex.errorCode());
    }
}
