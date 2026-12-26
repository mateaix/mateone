package vip.mate.mateone.application.auth;

import vip.mate.mateone.application.port.PasswordHasherPort;
import vip.mate.mateone.application.port.TokenIssuerPort;
import vip.mate.mateone.domain.appearance.AppearancePreference;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeMode;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class AuthApplicationService {

    public record RegisterCommand(
            String username,
            String email,
            String password,
            String displayName,
            String region,
            String locale
    ) {
    }

    public record LoginCommand(String username, String password) {
    }

    public record LocalSkipCommand(String deviceName, String platform, String locale) {
    }

    public record AuthTokensResult(
            String accessToken,
            String refreshToken,
            AccountProfile profile
    ) {
    }

    public record AccountProfile(
            String id,
            String username,
            String email,
            String displayName,
            String region,
            String locale,
            String themeMode,
            String themeId,
            boolean skipLoginLocal,
            String role,
            List<Device> devices
    ) {
    }

    private final AccountRepository accountRepository;
    private final DeviceRepository deviceRepository;
    private final AppearancePreferenceRepository appearanceRepository;
    private final PasswordHasherPort passwordHasher;
    private final TokenIssuerPort tokenIssuer;

    public AuthApplicationService(
            AccountRepository accountRepository,
            DeviceRepository deviceRepository,
            AppearancePreferenceRepository appearanceRepository,
            PasswordHasherPort passwordHasher,
            TokenIssuerPort tokenIssuer
    ) {
        this.accountRepository = accountRepository;
        this.deviceRepository = deviceRepository;
        this.appearanceRepository = appearanceRepository;
        this.passwordHasher = passwordHasher;
        this.tokenIssuer = tokenIssuer;
    }

    public AuthTokensResult register(RegisterCommand cmd) {
        if (cmd.username() == null || cmd.username().isBlank() || cmd.password() == null || cmd.password().length() < 6) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.credentials_required", "Username and password (>=6 chars) are required");
        }
        String cleanUser = cmd.username().trim();
        if (accountRepository.existsByUsername(cleanUser)) {
            throw new DomainException(ErrorCode.CONFLICT, "error.auth.username_exists", "Username is already registered");
        }
        String cleanEmail = (cmd.email() == null || cmd.email().isBlank()) ? null : cmd.email().trim();
        if (cleanEmail != null && accountRepository.existsByEmail(cleanEmail)) {
            throw new DomainException(ErrorCode.CONFLICT, "error.auth.email_exists", "Email is already registered");
        }

        long now = Instant.now().toEpochMilli();
        String id = "acc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        LocaleCode locale = LocaleCode.fromCode(cmd.locale());
        String region = (cmd.region() == null || cmd.region().isBlank()) ? "global" : cmd.region().trim();
        String displayName = (cmd.displayName() == null || cmd.displayName().isBlank()) ? cleanUser : cmd.displayName().trim();

        Account account = new Account(
                id, cleanUser, cleanEmail, passwordHasher.hash(cmd.password()),
                displayName, region, locale, ThemeMode.DARK, "mateone-dark",
                false, "active", "user", now, now
        );
        accountRepository.save(account);
        appearanceRepository.save(new AppearancePreference(id, locale, ThemeMode.DARK, "mateone-dark", null, now));

        return issueSession(account);
    }

    public AuthTokensResult login(LoginCommand cmd) {
        if (cmd.username() == null || cmd.password() == null) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "auth.invalid_credentials", "Invalid credentials");
        }
        Account account = accountRepository.findByUsername(cmd.username().trim())
                .orElseThrow(() -> new DomainException(ErrorCode.UNAUTHORIZED, "auth.invalid_credentials", "Invalid credentials"));
        if (account.skipLoginLocal() || !passwordHasher.verify(cmd.password(), account.passwordHash())) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "auth.invalid_credentials", "Invalid credentials");
        }
        return issueSession(account);
    }

    public AuthTokensResult refresh(String refreshToken) {
        var claims = tokenIssuer.parseAndVerify(refreshToken)
                .filter(c -> "refresh".equals(c.tokenType()))
                .orElseThrow(() -> new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.invalid_refresh_token", "Invalid refresh token"));
        Account account = accountRepository.findById(claims.accountId())
                .orElseThrow(() -> new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.account_not_found", "Account not found"));
        return issueSession(account);
    }

    public AuthTokensResult localSkip(LocalSkipCommand cmd) {
        long now = Instant.now().toEpochMilli();
        Account account = accountRepository.findFirstLocalSkip().orElseGet(() -> {
            String id = "local_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            LocaleCode loc = LocaleCode.fromCode(cmd != null ? cmd.locale() : null);
            Account created = new Account(
                    id, "local-agent", null, passwordHasher.hash(UUID.randomUUID().toString()),
                    "Local Mode", "local", loc, ThemeMode.DARK, "mateone-dark",
                    true, "active", "user", now, now
            );
            accountRepository.save(created);
            appearanceRepository.save(new AppearancePreference(id, loc, ThemeMode.DARK, "mateone-dark", null, now));
            return created;
        });

        String devName = (cmd != null && cmd.deviceName() != null && !cmd.deviceName().isBlank())
                ? cmd.deviceName().trim() : "Local Workstation";
        String plat = (cmd != null && cmd.platform() != null && !cmd.platform().isBlank())
                ? cmd.platform().trim() : "local";
        List<Device> existing = deviceRepository.findByAccountId(account.id());
        boolean alreadyRegistered = existing.stream()
                .anyMatch(d -> d.deviceName().equalsIgnoreCase(devName));
        if (!alreadyRegistered) {
            deviceRepository.save(new Device(
                    "dev_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                    account.id(), devName, plat, "0.3.1-SNAPSHOT", "{}",
                    false, false, true, false, now, null, now
            ));
        }
        return issueSession(account);
    }

    public AccountProfile getProfile(String accountId) {
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        return toProfile(account, deviceRepository.findByAccountId(account.id()));
    }

    private AuthTokensResult issueSession(Account account) {
        String access = tokenIssuer.issueAccessToken(account.id(), account.username(), account.role(), account.skipLoginLocal());
        String refresh = tokenIssuer.issueRefreshToken(account.id(), account.username(), account.role(), account.skipLoginLocal());
        List<Device> devices = deviceRepository.findByAccountId(account.id());
        return new AuthTokensResult(access, refresh, toProfile(account, devices));
    }

    private static AccountProfile toProfile(Account account, List<Device> devices) {
        return new AccountProfile(
                account.id(),
                account.username(),
                account.email(),
                account.displayName(),
                account.region(),
                account.locale().code(),
                account.themeMode().wireValue(),
                account.themeId(),
                account.skipLoginLocal(),
                account.role(),
                devices
        );
    }
}
