package vip.mate.mateone.application.auth;

import vip.mate.mateone.application.port.PasswordHasherPort;
import vip.mate.mateone.application.port.TokenIssuerPort;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.domain.appearance.AppearancePreference;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.domain.identity.PasswordResetToken;
import vip.mate.mateone.domain.identity.PasswordResetTokenRepository;
import vip.mate.mateone.domain.identity.RefreshToken;
import vip.mate.mateone.domain.identity.RefreshTokenRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeMode;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

public class AuthApplicationService {

    private static final String AUTH_AUDIT_TENANT = "system-auth";
    private static final long PASSWORD_RESET_TTL_MS = 15L * 60L * 1000L;
    private static final Pattern BASIC_EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    public record AuthPolicyConfig(
            Set<String> bootstrapAdminUsernames,
            int maxFailedLoginAttempts,
            long lockoutDurationSeconds,
            boolean exposeResetTokenInDev,
            long refreshTtlSeconds
    ) {
        public static AuthPolicyConfig defaults() {
            return new AuthPolicyConfig(Set.of(), 5, 900L, true, 2_592_000L);
        }

        public AuthPolicyConfig {
            bootstrapAdminUsernames = bootstrapAdminUsernames == null
                    ? Set.of()
                    : bootstrapAdminUsernames.stream()
                            .filter(s -> s != null && !s.isBlank())
                            .map(s -> s.trim().toLowerCase(Locale.ROOT))
                            .collect(java.util.stream.Collectors.toUnmodifiableSet());
            maxFailedLoginAttempts = Math.max(1, maxFailedLoginAttempts);
            lockoutDurationSeconds = Math.max(1L, lockoutDurationSeconds);
            refreshTtlSeconds = Math.max(60L, refreshTtlSeconds);
        }
    }

    public record RegisterCommand(
            String username,
            String email,
            String password,
            String displayName,
            String region,
            String locale
    ) {
    }

    public record LoginCommand(
            String username,
            String email,
            String identifier,
            String password
    ) {
        public LoginCommand(String username, String password) {
            this(username, null, null, password);
        }
    }

    public record LocalSkipCommand(String deviceName, String platform, String locale) {
    }

    public record ChangePasswordCommand(String currentPassword, String newPassword) {
    }

    public record UpdateProfileCommand(String displayName, String email, String region) {
    }

    public record LogoutCommand(String refreshToken, boolean allSessions) {
    }

    public record PasswordResetRequestResult(boolean accepted, String devResetToken) {
    }

    public record ConfirmPasswordResetCommand(String resetToken, String newPassword) {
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

    private static final class FailedAttemptState {
        int count;
        long lockedUntilMs;
    }

    private final AccountRepository accountRepository;
    private final DeviceRepository deviceRepository;
    private final AppearancePreferenceRepository appearanceRepository;
    private final PasswordHasherPort passwordHasher;
    private final TokenIssuerPort tokenIssuer;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordResetTokenRepository passwordResetTokenRepository;
    private final AuditApplicationService auditService;
    private final AuthPolicyConfig policyConfig;
    private final ConcurrentHashMap<String, FailedAttemptState> failedAttempts = new ConcurrentHashMap<>();

    public AuthApplicationService(
            AccountRepository accountRepository,
            DeviceRepository deviceRepository,
            AppearancePreferenceRepository appearanceRepository,
            PasswordHasherPort passwordHasher,
            TokenIssuerPort tokenIssuer
    ) {
        this(
                accountRepository,
                deviceRepository,
                appearanceRepository,
                passwordHasher,
                tokenIssuer,
                null,
                null,
                null,
                AuthPolicyConfig.defaults()
        );
    }

    public AuthApplicationService(
            AccountRepository accountRepository,
            DeviceRepository deviceRepository,
            AppearancePreferenceRepository appearanceRepository,
            PasswordHasherPort passwordHasher,
            TokenIssuerPort tokenIssuer,
            RefreshTokenRepository refreshTokenRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            AuditApplicationService auditService,
            AuthPolicyConfig policyConfig
    ) {
        this.accountRepository = accountRepository;
        this.deviceRepository = deviceRepository;
        this.appearanceRepository = appearanceRepository;
        this.passwordHasher = passwordHasher;
        this.tokenIssuer = tokenIssuer;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.auditService = auditService;
        this.policyConfig = policyConfig != null ? policyConfig : AuthPolicyConfig.defaults();
    }

    public AuthTokensResult register(RegisterCommand cmd) {
        if (cmd.username() == null || cmd.username().isBlank() || cmd.password() == null || cmd.password().length() < 6) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.credentials_required", "Username and password (>=6 chars) are required");
        }
        String cleanUser = cmd.username().trim();
        if (accountRepository.existsByUsername(cleanUser)) {
            throw new DomainException(ErrorCode.CONFLICT, "error.auth.username_exists", "Username is already registered");
        }
        String cleanEmail = normalizeAndValidateEmail(cmd.email());
        if (cleanEmail != null && accountRepository.existsByEmail(cleanEmail)) {
            throw new DomainException(ErrorCode.CONFLICT, "error.auth.email_exists", "Email is already registered");
        }

        long now = Instant.now().toEpochMilli();
        String id = "acc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        LocaleCode locale = LocaleCode.fromCode(cmd.locale());
        String region = (cmd.region() == null || cmd.region().isBlank()) ? "global" : cmd.region().trim();
        String displayName = (cmd.displayName() == null || cmd.displayName().isBlank()) ? cleanUser : cmd.displayName().trim();
        String role = policyConfig.bootstrapAdminUsernames().contains(cleanUser.toLowerCase(Locale.ROOT))
                ? "admin"
                : "user";

        Account account = new Account(
                id, cleanUser, cleanEmail, passwordHasher.hash(cmd.password()),
                displayName, region, locale, ThemeMode.DARK, "mateone-dark",
                false, "active", role, now, now, 1
        );
        accountRepository.save(account);
        appearanceRepository.save(new AppearancePreference(id, locale, ThemeMode.DARK, "mateone-dark", null, now));

        recordAudit(id, "auth.register", id, "success", null);
        return issueSession(account, null);
    }

    public AuthTokensResult login(LoginCommand cmd) {
        String identifier = cmd == null ? null : firstNonBlank(cmd.identifier(), cmd.username(), cmd.email());
        if (identifier == null || cmd.password() == null) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "auth.invalid_credentials", "Invalid credentials");
        }
        String trimmedIdentifier = identifier.trim();
        String lockoutKey = trimmedIdentifier.toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();

        if (isLockedOut(lockoutKey, now)) {
            recordAudit("anonymous", "auth.login", lockoutKey, "locked", null);
            throw new DomainException(
                    ErrorCode.RATE_LIMITED,
                    "error.auth.account_locked",
                    "Too many failed login attempts. Please try again later"
            );
        }

        Account account = accountRepository.findByUsername(trimmedIdentifier)
                .or(() -> accountRepository.findByEmail(trimmedIdentifier.toLowerCase(Locale.ROOT)))
                .orElse(null);

        if (account != null && !"active".equalsIgnoreCase(account.status())) {
            recordAudit(account.id(), "auth.login", account.id(), "disabled", null);
            throw new DomainException(
                    ErrorCode.FORBIDDEN,
                    "error.auth.account_disabled",
                    "This account has been disabled"
            );
        }

        if (account == null || account.skipLoginLocal() || !passwordHasher.verify(cmd.password(), account.passwordHash())) {
            registerFailedAttempt(lockoutKey, now);
            recordAudit(account != null ? account.id() : "anonymous", "auth.login", lockoutKey, "failed", null);
            throw new DomainException(ErrorCode.UNAUTHORIZED, "auth.invalid_credentials", "Invalid credentials");
        }

        failedAttempts.remove(lockoutKey);
        if (account.username() != null) {
            failedAttempts.remove(account.username().toLowerCase(Locale.ROOT));
        }
        if (account.email() != null) {
            failedAttempts.remove(account.email().toLowerCase(Locale.ROOT));
        }
        recordAudit(account.id(), "auth.login", account.id(), "success", null);
        return issueSession(account, null);
    }

    public AuthTokensResult refresh(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank()) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.invalid_refresh_token", "Invalid refresh token");
        }
        String raw = refreshToken.trim();
        var claims = tokenIssuer.parseAndVerify(raw)
                .filter(c -> "refresh".equals(c.tokenType()))
                .orElseThrow(() -> new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.invalid_refresh_token", "Invalid refresh token"));
        Account account = accountRepository.findById(claims.accountId())
                .orElseThrow(() -> new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.account_not_found", "Account not found"));
        if (!"active".equalsIgnoreCase(account.status())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.auth.account_disabled", "This account has been disabled");
        }
        if (claims.tokenVersion() != account.tokenVersion()) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.invalid_refresh_token", "Invalid refresh token");
        }

        if (refreshTokenRepository == null) {
            return issueSession(account, null);
        }

        long now = Instant.now().toEpochMilli();
        String hash = sha256Hex(raw);
        RefreshToken stored = refreshTokenRepository.findByTokenHash(hash)
                .orElseThrow(() -> new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.invalid_refresh_token", "Invalid refresh token"));

        if (stored.expiresAt() <= now) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.invalid_refresh_token", "Invalid refresh token");
        }
        if (stored.revoked()) {
            // Replay attack detected: revoke the entire token family immediately.
            refreshTokenRepository.revokeFamily(stored.familyId());
            recordAudit(account.id(), "auth.refresh.replay_detected", stored.familyId(), "denied", null);
            throw new DomainException(
                    ErrorCode.UNAUTHORIZED,
                    "error.auth.refresh_token_reused",
                    "Refresh token reuse detected; session family revoked"
            );
        }

        IssuedSessionWithId issued = issueSessionWithRefreshId(account, stored.familyId());
        refreshTokenRepository.save(stored.withReplacedBy(issued.refreshTokenId(), now));
        return issued.result();
    }

    public void logout(String accountId, LogoutCommand cmd) {
        if (cmd != null && cmd.allSessions()) {
            logoutAll(accountId);
            return;
        }
        if (refreshTokenRepository != null && cmd != null && cmd.refreshToken() != null && !cmd.refreshToken().isBlank()) {
            String hash = sha256Hex(cmd.refreshToken().trim());
            refreshTokenRepository.findByTokenHash(hash)
                    .filter(rt -> accountId.equals(rt.accountId()))
                    .ifPresent(rt -> refreshTokenRepository.revokeFamily(rt.familyId()));
        }
        recordAudit(accountId, "auth.logout", accountId, "success", null);
    }

    public void logoutAll(String accountId) {
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        long now = Instant.now().toEpochMilli();
        accountRepository.save(account.withNextTokenVersion(now));
        if (refreshTokenRepository != null) {
            refreshTokenRepository.revokeAllByAccountId(accountId);
        }
        recordAudit(accountId, "auth.logout_all", accountId, "success", null);
    }

    public AuthTokensResult changePassword(String accountId, ChangePasswordCommand cmd) {
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        if (account.skipLoginLocal()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.auth.local_skip_unsupported",
                    "This operation is not supported for local-skip accounts"
            );
        }
        if (cmd == null || cmd.currentPassword() == null || cmd.newPassword() == null || cmd.newPassword().length() < 8) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.auth.credentials_required",
                    "Current password and new password (>=8 chars) are required"
            );
        }
        if (!passwordHasher.verify(cmd.currentPassword(), account.passwordHash())) {
            recordAudit(accountId, "auth.password_changed", accountId, "failed", null);
            throw new DomainException(
                    ErrorCode.UNAUTHORIZED,
                    "error.auth.password_mismatch",
                    "Current password is incorrect"
            );
        }
        if (cmd.newPassword().equals(cmd.currentPassword())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.auth.same_password",
                    "New password must differ from current password"
            );
        }

        long now = Instant.now().toEpochMilli();
        Account updated = account.withPasswordAndNextTokenVersion(passwordHasher.hash(cmd.newPassword()), now);
        accountRepository.save(updated);
        if (refreshTokenRepository != null) {
            refreshTokenRepository.revokeAllByAccountId(accountId);
        }
        clearLockoutsForAccount(updated);
        recordAudit(accountId, "auth.password_changed", accountId, "success", null);
        return issueSession(updated, null);
    }

    public PasswordResetRequestResult requestPasswordReset(String identifier) {
        if (identifier == null || identifier.isBlank() || passwordResetTokenRepository == null) {
            return new PasswordResetRequestResult(true, null);
        }
        String trimmed = identifier.trim();
        Account account = accountRepository.findByUsername(trimmed)
                .or(() -> accountRepository.findByEmail(trimmed.toLowerCase(Locale.ROOT)))
                .filter(a -> !a.skipLoginLocal() && "active".equalsIgnoreCase(a.status()))
                .orElse(null);
        if (account == null) {
            return new PasswordResetRequestResult(true, null);
        }

        long now = Instant.now().toEpochMilli();
        passwordResetTokenRepository.invalidateActiveByAccountId(account.id());
        String rawToken = "rst_" + UUID.randomUUID().toString().replace("-", "");
        passwordResetTokenRepository.save(new PasswordResetToken(
                "prt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                account.id(),
                sha256Hex(rawToken),
                false,
                now + PASSWORD_RESET_TTL_MS,
                now
        ));
        recordAudit(account.id(), "auth.password_reset.requested", account.id(), "success", null);
        return new PasswordResetRequestResult(true, policyConfig.exposeResetTokenInDev() ? rawToken : null);
    }

    public void confirmPasswordReset(ConfirmPasswordResetCommand cmd) {
        if (cmd == null || cmd.resetToken() == null || cmd.resetToken().isBlank()
                || cmd.newPassword() == null || cmd.newPassword().length() < 8) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.auth.invalid_reset_token",
                    "Invalid reset token or password (<8 chars)"
            );
        }
        if (passwordResetTokenRepository == null) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.auth.invalid_reset_token",
                    "Invalid or expired password reset token"
            );
        }
        long now = Instant.now().toEpochMilli();
        String hash = sha256Hex(cmd.resetToken().trim());
        PasswordResetToken stored = passwordResetTokenRepository.findByTokenHash(hash)
                .filter(t -> !t.used() && t.expiresAt() > now)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.auth.invalid_reset_token",
                        "Invalid or expired password reset token"
                ));

        Account account = accountRepository.findById(stored.accountId())
                .filter(a -> !a.skipLoginLocal() && "active".equalsIgnoreCase(a.status()))
                .orElseThrow(() -> new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.auth.invalid_reset_token",
                        "Invalid or expired password reset token"
                ));

        Account updated = account.withPasswordAndNextTokenVersion(passwordHasher.hash(cmd.newPassword()), now);
        accountRepository.save(updated);
        passwordResetTokenRepository.save(stored.withUsed(true));
        if (refreshTokenRepository != null) {
            refreshTokenRepository.revokeAllByAccountId(account.id());
        }
        clearLockoutsForAccount(updated);
        recordAudit(account.id(), "auth.password_reset.confirmed", account.id(), "success", null);
    }

    public AccountProfile updateProfile(String accountId, UpdateProfileCommand cmd) {
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        String nextDisplayName = (cmd != null && cmd.displayName() != null && !cmd.displayName().isBlank())
                ? cmd.displayName().trim()
                : account.displayName();
        String nextRegion = (cmd != null && cmd.region() != null && !cmd.region().isBlank())
                ? cmd.region().trim()
                : account.region();
        String nextEmail = account.email();
        if (cmd != null && cmd.email() != null) {
            String candidate = normalizeAndValidateEmail(cmd.email());
            if (candidate != null && !candidate.equalsIgnoreCase(account.email() == null ? "" : account.email())) {
                if (accountRepository.existsByEmail(candidate)) {
                    throw new DomainException(ErrorCode.CONFLICT, "error.auth.email_exists", "Email is already registered");
                }
            }
            nextEmail = candidate;
        }
        long now = Instant.now().toEpochMilli();
        Account updated = account.withProfile(nextDisplayName, nextEmail, nextRegion, now);
        accountRepository.save(updated);
        return toProfile(updated, deviceRepository.findByAccountId(updated.id()));
    }

    public AuthTokensResult localSkip(LocalSkipCommand cmd) {
        long now = Instant.now().toEpochMilli();
        Account account = accountRepository.findFirstLocalSkip().orElseGet(() -> {
            String id = "local_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            LocaleCode loc = LocaleCode.fromCode(cmd != null ? cmd.locale() : null);
            Account created = new Account(
                    id, "local-agent", null, passwordHasher.hash(UUID.randomUUID().toString()),
                    "Local Mode", "local", loc, ThemeMode.DARK, "mateone-dark",
                    true, "active", "user", now, now, 1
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
                    account.id(), devName, plat, "0.3.4-SNAPSHOT", "{}",
                    false, false, true, false, now, null, now
            ));
        }
        return issueSession(account, null);
    }

    public AccountProfile getProfile(String accountId) {
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        return toProfile(account, deviceRepository.findByAccountId(account.id()));
    }

    private record IssuedSessionWithId(AuthTokensResult result, String refreshTokenId) {
    }

    public AuthTokensResult issueSessionTokensForAccount(Account account) {
        return issueSession(account, null);
    }

    public AuthTokensResult issueScopedTokensForAccount(Account account, String tenantId) {
        int tv = Math.max(1, account.tokenVersion());
        String tid = (tenantId == null || tenantId.isBlank()) ? "org-default" : tenantId.trim();
        String access = tokenIssuer.issueScopedAccessToken(
                account.id(), account.username(), account.role(), account.skipLoginLocal(), tv, tid
        );
        String refresh = tokenIssuer.issueRefreshToken(
                account.id(), account.username(), account.role(), account.skipLoginLocal(), tv
        );
        if (refreshTokenRepository != null) {
            long now = Instant.now().toEpochMilli();
            String refreshId = "rt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
            String familyId = "fam_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
            refreshTokenRepository.save(new RefreshToken(
                    refreshId,
                    account.id(),
                    sha256Hex(refresh),
                    familyId,
                    null,
                    false,
                    now + policyConfig.refreshTtlSeconds() * 1000L,
                    now,
                    null
            ));
        }
        List<Device> devices = deviceRepository.findByAccountId(account.id());
        return new AuthTokensResult(access, refresh, toProfile(account, devices));
    }

    private AuthTokensResult issueSession(Account account, String existingFamilyId) {
        return issueSessionWithRefreshId(account, existingFamilyId).result();
    }

    private IssuedSessionWithId issueSessionWithRefreshId(Account account, String existingFamilyId) {
        int tv = Math.max(1, account.tokenVersion());
        String access = tokenIssuer.issueAccessToken(account.id(), account.username(), account.role(), account.skipLoginLocal(), tv);
        String refresh = tokenIssuer.issueRefreshToken(account.id(), account.username(), account.role(), account.skipLoginLocal(), tv);
        String refreshId = "rt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        if (refreshTokenRepository != null) {
            long now = Instant.now().toEpochMilli();
            String familyId = (existingFamilyId == null || existingFamilyId.isBlank())
                    ? "fam_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16)
                    : existingFamilyId;
            refreshTokenRepository.save(new RefreshToken(
                    refreshId,
                    account.id(),
                    sha256Hex(refresh),
                    familyId,
                    null,
                    false,
                    now + policyConfig.refreshTtlSeconds() * 1000L,
                    now,
                    null
            ));
        }
        List<Device> devices = deviceRepository.findByAccountId(account.id());
        return new IssuedSessionWithId(new AuthTokensResult(access, refresh, toProfile(account, devices)), refreshId);
    }

    private boolean isLockedOut(String key, long nowMs) {
        FailedAttemptState state = failedAttempts.get(key);
        if (state == null) {
            return false;
        }
        synchronized (state) {
            if (state.lockedUntilMs > nowMs) {
                return true;
            }
            if (state.lockedUntilMs > 0L) {
                state.lockedUntilMs = 0L;
                state.count = 0;
            }
            return false;
        }
    }

    private void registerFailedAttempt(String key, long nowMs) {
        FailedAttemptState state = failedAttempts.computeIfAbsent(key, ignored -> new FailedAttemptState());
        synchronized (state) {
            state.count += 1;
            if (state.count >= policyConfig.maxFailedLoginAttempts()) {
                state.lockedUntilMs = nowMs + policyConfig.lockoutDurationSeconds() * 1000L;
            }
        }
    }

    private void clearLockoutsForAccount(Account account) {
        if (account.username() != null) {
            failedAttempts.remove(account.username().toLowerCase(Locale.ROOT));
        }
        if (account.email() != null) {
            failedAttempts.remove(account.email().toLowerCase(Locale.ROOT));
        }
    }

    private void recordAudit(String actorAccountId, String action, String resourceId, String outcome, String detailJson) {
        if (auditService == null) {
            return;
        }
        try {
            auditService.appendLog(actorAccountId, new AuditApplicationService.AppendAuditCommand(
                    AUTH_AUDIT_TENANT, action, "account", resourceId, outcome, detailJson
            ));
        } catch (Exception ignored) {
            // Audit failure must not break authentication flow
        }
    }

    private static String normalizeAndValidateEmail(String rawEmail) {
        if (rawEmail == null || rawEmail.isBlank()) {
            return null;
        }
        String normalized = rawEmail.trim().toLowerCase(Locale.ROOT);
        if (!BASIC_EMAIL_PATTERN.matcher(normalized).matches()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.invalid_email", "Invalid email address format");
        }
        return normalized;
    }

    private static String firstNonBlank(String... values) {
        if (values == null) return null;
        for (String v : values) {
            if (v != null && !v.isBlank()) {
                return v;
            }
        }
        return null;
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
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
