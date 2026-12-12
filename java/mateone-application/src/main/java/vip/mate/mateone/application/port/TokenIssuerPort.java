package vip.mate.mateone.application.port;

import java.util.Optional;

public interface TokenIssuerPort {
    record TokenClaims(String accountId, String username, String role, boolean localSkip, String tokenType) {
    }

    String issueAccessToken(String accountId, String username, String role, boolean localSkip);
    String issueRefreshToken(String accountId, String username, String role, boolean localSkip);
    Optional<TokenClaims> parseAndVerify(String token);
}
