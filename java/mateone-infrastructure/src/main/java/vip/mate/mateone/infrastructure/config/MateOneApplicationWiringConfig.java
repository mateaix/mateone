package vip.mate.mateone.infrastructure.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import vip.mate.mateone.application.appearance.AppearanceApplicationService;
import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.application.port.PasswordHasherPort;
import vip.mate.mateone.application.port.TokenIssuerPort;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.identity.DeviceRepository;

@Configuration
public class MateOneApplicationWiringConfig {

    @Bean
    public AuthApplicationService authApplicationService(
            AccountRepository accountRepository,
            DeviceRepository deviceRepository,
            AppearancePreferenceRepository appearanceRepository,
            PasswordHasherPort passwordHasher,
            TokenIssuerPort tokenIssuer
    ) {
        return new AuthApplicationService(
                accountRepository,
                deviceRepository,
                appearanceRepository,
                passwordHasher,
                tokenIssuer
        );
    }

    @Bean
    public AppearanceApplicationService appearanceApplicationService(
            AppearancePreferenceRepository appearanceRepository
    ) {
        return new AppearanceApplicationService(appearanceRepository);
    }
}
