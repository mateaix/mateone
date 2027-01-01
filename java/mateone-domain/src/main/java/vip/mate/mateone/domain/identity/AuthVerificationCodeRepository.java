package vip.mate.mateone.domain.identity;

import java.util.Optional;

public interface AuthVerificationCodeRepository {
    AuthVerificationCode save(AuthVerificationCode code);

    Optional<AuthVerificationCode> findLatestActive(String channel, String target, String purpose);

    void invalidateActive(String channel, String target, String purpose);
}
