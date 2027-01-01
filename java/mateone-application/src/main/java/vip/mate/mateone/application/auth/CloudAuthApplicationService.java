package vip.mate.mateone.application.auth;

import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.application.port.PasswordHasherPort;
import vip.mate.mateone.domain.appearance.AppearancePreference;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.identity.AuthVerificationCode;
import vip.mate.mateone.domain.identity.AuthVerificationCodeRepository;
import vip.mate.mateone.domain.identity.QrLoginHandoff;
import vip.mate.mateone.domain.identity.QrLoginHandoffRepository;
import vip.mate.mateone.domain.identity.SsoConnection;
import vip.mate.mateone.domain.identity.SsoConnectionRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeMode;
import vip.mate.mateone.domain.tenant.Tenant;
import vip.mate.mateone.domain.tenant.TenantRepository;
import vip.mate.mateone.domain.tenant.WorkspaceMember;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

public class CloudAuthApplicationService {

    private static final String DEFAULT_TENANT_ID = "org-default";
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern PHONE_PATTERN = Pattern.compile("^\\+?[0-9]{6,20}$");
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public record CloudAuthPolicy(
            String region,
            String minClientVersion,
            boolean localSkipEnabled,
            boolean ssoEnabled,
            boolean exposeDevTokens,
            long qrHandoffTtlSeconds,
            long otpTtlSeconds,
            long otpCooldownSeconds
    ) {
        public static CloudAuthPolicy defaults() {
            return new CloudAuthPolicy("cn", "0.3.0", true, true, false, 300L, 300L, 30L);
        }

        public CloudAuthPolicy {
            region = (region == null || region.isBlank()) ? "cn" : region.trim().toLowerCase(Locale.ROOT);
            minClientVersion = (minClientVersion == null || minClientVersion.isBlank()) ? "0.3.0" : minClientVersion.trim();
            qrHandoffTtlSeconds = Math.max(30L, qrHandoffTtlSeconds);
            otpTtlSeconds = Math.max(30L, otpTtlSeconds);
            otpCooldownSeconds = Math.max(0L, otpCooldownSeconds);
        }
    }

    public record AuthProvidersView(
            String region,
            List<String> methods,
            boolean localSkipEnabled,
            boolean ssoEnabled,
            String minClientVersion
    ) {
    }

    public record SsoConnectionView(
            String id,
            String tenantId,
            String orgSlug,
            String emailDomain,
            String providerType,
            String displayName,
            String issuerUrl,
            String authorizationUrl,
            String clientId,
            String region,
            boolean enabled
    ) {
    }

    public record LoginDiscoveryView(
            String region,
            List<String> methods,
            boolean accountExists,
            List<SsoConnectionView> ssoConnections
    ) {
    }

    public record SsoOrgDiscoveryView(
            String region,
            String orgSlug,
            List<SsoConnectionView> connections
    ) {
    }

    public record UpsertSsoConnectionCommand(
            String id,
            String tenantId,
            String orgSlug,
            String emailDomain,
            String providerType,
            String displayName,
            String issuerUrl,
            String authorizationUrl,
            String clientId,
            String region,
            Boolean enabled
    ) {
    }

    public record OtpRequestResult(
            String status,
            String channel,
            String maskedTarget,
            long expiresInSeconds,
            String devCode
    ) {
    }

    public record VerifyOtpCommand(
            String channel,
            String target,
            String code,
            String purpose,
            String displayName,
            String locale
    ) {
    }

    public record QrHandoffCreatedView(
            String handoffId,
            String scanToken,
            String pollSecret,
            String qrPayload,
            String status,
            long expiresAt
    ) {
    }

    public record ClaimQrHandoffCommand(
            String scanToken,
            String pollSecretHash,
            String deviceId,
            String deviceName,
            String platform
    ) {
    }

    public record QrHandoffStateView(
            String handoffId,
            String status,
            String claimerDeviceId,
            String claimerDeviceName,
            String claimerPlatform,
            long expiresAt
    ) {
    }

    public record QrHandoffPollView(
            String handoffId,
            String status,
            AuthApplicationService.AuthTokensResult tokens
    ) {
    }

    public record AccountMembershipView(
            String tenantId,
            String slug,
            String name,
            String role,
            boolean active
    ) {
    }

    private final AuthApplicationService authService;
    private final AccountRepository accountRepository;
    private final AppearancePreferenceRepository appearanceRepository;
    private final PasswordHasherPort passwordHasher;
    private final TenantRepository tenantRepository;
    private final AuthVerificationCodeRepository otpRepository;
    private final QrLoginHandoffRepository qrRepository;
    private final SsoConnectionRepository ssoRepository;
    private final AuditApplicationService auditService;
    private final CloudAuthPolicy policy;

    public CloudAuthApplicationService(
            AuthApplicationService authService,
            AccountRepository accountRepository,
            AppearancePreferenceRepository appearanceRepository,
            PasswordHasherPort passwordHasher,
            TenantRepository tenantRepository,
            AuthVerificationCodeRepository otpRepository,
            QrLoginHandoffRepository qrRepository,
            SsoConnectionRepository ssoRepository,
            AuditApplicationService auditService,
            CloudAuthPolicy policy
    ) {
        this.authService = authService;
        this.accountRepository = accountRepository;
        this.appearanceRepository = appearanceRepository;
        this.passwordHasher = passwordHasher;
        this.tenantRepository = tenantRepository;
        this.otpRepository = otpRepository;
        this.qrRepository = qrRepository;
        this.ssoRepository = ssoRepository;
        this.auditService = auditService;
        this.policy = policy != null ? policy : CloudAuthPolicy.defaults();
    }

    public AuthProvidersView getProviders() {
        List<String> methods = new ArrayList<>(List.of("password", "email_otp", "phone_otp", "qr_handoff"));
        if (policy.ssoEnabled()) {
            methods.add("sso");
        }
        if (policy.localSkipEnabled()) {
            methods.add("local_skip");
        }
        return new AuthProvidersView(
                policy.region(),
                methods,
                policy.localSkipEnabled(),
                policy.ssoEnabled(),
                policy.minClientVersion()
        );
    }

    public LoginDiscoveryView discoverByEmail(String rawEmail) {
        String email = normalizeEmail(rawEmail);
        String domain = email.substring(email.indexOf('@') + 1);
        List<SsoConnectionView> ssoViews = policy.ssoEnabled()
                ? ssoRepository.findEnabledByEmailDomain(domain).stream().map(CloudAuthApplicationService::toSsoView).toList()
                : List.of();
        boolean exists = accountRepository.findByEmail(email).isPresent();
        List<String> methods = new ArrayList<>();
        if (!ssoViews.isEmpty()) {
            methods.add("sso");
        }
        methods.add("email_otp");
        if (exists) {
            methods.add("password");
        }
        return new LoginDiscoveryView(policy.region(), methods, exists, ssoViews);
    }

    public SsoOrgDiscoveryView discoverSsoOrg(String orgOrDomain) {
        if (!policy.ssoEnabled()) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.auth.sso_disabled", "SSO is disabled on this server");
        }
        String key = (orgOrDomain == null ? "" : orgOrDomain.trim().toLowerCase(Locale.ROOT));
        if (key.isEmpty()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.org_required", "Organization slug or email domain is required");
        }
        Optional<SsoConnection> bySlug = ssoRepository.findByOrgSlug(key).filter(SsoConnection::enabled);
        if (bySlug.isPresent()) {
            SsoConnection c = bySlug.get();
            return new SsoOrgDiscoveryView(c.region(), c.orgSlug(), List.of(toSsoView(c)));
        }
        List<SsoConnection> byDomain = ssoRepository.findEnabledByEmailDomain(key);
        if (!byDomain.isEmpty()) {
            return new SsoOrgDiscoveryView(
                    policy.region(),
                    byDomain.get(0).orgSlug(),
                    byDomain.stream().map(CloudAuthApplicationService::toSsoView).toList()
            );
        }
        throw new DomainException(ErrorCode.NOT_FOUND, "error.auth.sso_not_found", "No enabled SSO connection found for organization");
    }

    public SsoConnectionView upsertSsoConnection(String actorAccountId, UpsertSsoConnectionCommand cmd) {
        if (cmd == null || isBlank(cmd.orgSlug()) || isBlank(cmd.emailDomain()) || isBlank(cmd.displayName())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.sso_invalid", "orgSlug, emailDomain, and displayName are required");
        }
        String slug = cmd.orgSlug().trim().toLowerCase(Locale.ROOT);
        String domain = cmd.emailDomain().trim().toLowerCase(Locale.ROOT);
        String providerType = isBlank(cmd.providerType()) ? "oidc" : cmd.providerType().trim().toLowerCase(Locale.ROOT);
        String tenantId = isBlank(cmd.tenantId()) ? DEFAULT_TENANT_ID : cmd.tenantId().trim();
        String region = isBlank(cmd.region()) ? policy.region() : cmd.region().trim().toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();

        SsoConnection existing = !isBlank(cmd.id())
                ? ssoRepository.findById(cmd.id().trim()).orElse(null)
                : ssoRepository.findByOrgSlug(slug).orElse(null);

        String id = existing != null ? existing.id() : "sso_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        long createdAt = existing != null ? existing.createdAt() : now;
        boolean enabled = cmd.enabled() != null ? cmd.enabled() : (existing == null || existing.enabled());

        SsoConnection saved = ssoRepository.save(new SsoConnection(
                id,
                tenantId,
                slug,
                domain,
                providerType,
                cmd.displayName().trim(),
                trimToNull(cmd.issuerUrl()),
                trimToNull(cmd.authorizationUrl()),
                trimToNull(cmd.clientId()),
                region,
                enabled,
                createdAt,
                now
        ));
        recordAudit(actorAccountId, tenantId, "auth.sso_upsert", id, "ok", "{\"orgSlug\":\"" + slug + "\"}");
        return toSsoView(saved);
    }

    public List<SsoConnectionView> listSsoConnections() {
        return ssoRepository.findAll().stream().map(CloudAuthApplicationService::toSsoView).toList();
    }

    public void deleteSsoConnection(String actorAccountId, String id) {
        if (isBlank(id)) {
            return;
        }
        ssoRepository.deleteById(id.trim());
        recordAudit(actorAccountId, DEFAULT_TENANT_ID, "auth.sso_delete", id.trim(), "ok", "{}");
    }

    public OtpRequestResult requestOtp(String rawChannel, String rawTarget, String rawPurpose) {
        String channel = normalizeChannel(rawChannel);
        String target = normalizeOtpTarget(channel, rawTarget);
        String purpose = isBlank(rawPurpose) ? "login" : rawPurpose.trim().toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();

        if (policy.otpCooldownSeconds() > 0L) {
            Optional<AuthVerificationCode> prev = otpRepository.findLatestActive(channel, target, purpose);
            if (prev.isPresent() && now - prev.get().createdAt() < policy.otpCooldownSeconds() * 1000L) {
                throw new DomainException(
                        ErrorCode.RATE_LIMITED,
                        "error.auth.otp_cooldown",
                        "Please wait before requesting another verification code"
                );
            }
        }

        otpRepository.invalidateActive(channel, target, purpose);

        String id = "otp_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String code = String.format(Locale.ROOT, "%06d", SECURE_RANDOM.nextInt(1_000_000));
        String hash = AuthApplicationService.sha256Hex(id + ":" + code);
        otpRepository.save(new AuthVerificationCode(
                id,
                channel,
                target,
                purpose,
                hash,
                0,
                5,
                false,
                now + policy.otpTtlSeconds() * 1000L,
                now
        ));
        recordAudit(null, DEFAULT_TENANT_ID, "auth.otp_request", id, "ok", "{\"channel\":\"" + channel + "\"}");
        return new OtpRequestResult(
                "sent",
                channel,
                maskTarget(channel, target),
                policy.otpTtlSeconds(),
                policy.exposeDevTokens() ? code : null
        );
    }

    public AuthApplicationService.AuthTokensResult verifyOtpAndLogin(VerifyOtpCommand cmd) {
        if (cmd == null || isBlank(cmd.code())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.otp_invalid", "Verification code is required");
        }
        String channel = normalizeChannel(cmd.channel());
        String target = normalizeOtpTarget(channel, cmd.target());
        String purpose = isBlank(cmd.purpose()) ? "login" : cmd.purpose().trim().toLowerCase(Locale.ROOT);
        long now = Instant.now().toEpochMilli();

        AuthVerificationCode record = otpRepository.findLatestActive(channel, target, purpose)
                .orElseThrow(() -> new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.otp_invalid", "Verification code invalid or expired"));
        if (record.consumed() || record.expiresAt() <= now || record.attempts() >= record.maxAttempts()) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.otp_invalid", "Verification code invalid or expired");
        }

        String candidateHash = AuthApplicationService.sha256Hex(record.id() + ":" + cmd.code().trim());
        if (!constantTimeEquals(record.codeHash(), candidateHash)) {
            int nextAttempts = record.attempts() + 1;
            boolean exhaust = nextAttempts >= record.maxAttempts();
            otpRepository.save(new AuthVerificationCode(
                    record.id(), record.channel(), record.target(), record.purpose(), record.codeHash(),
                    nextAttempts, record.maxAttempts(), exhaust, record.expiresAt(), record.createdAt()
            ));
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.otp_invalid", "Verification code invalid or expired");
        }

        otpRepository.save(new AuthVerificationCode(
                record.id(), record.channel(), record.target(), record.purpose(), record.codeHash(),
                record.attempts() + 1, record.maxAttempts(), true, record.expiresAt(), record.createdAt()
        ));

        Account account = resolveOrCreateAccountForOtp(channel, target, cmd.displayName(), cmd.locale(), now);
        if (!"active".equalsIgnoreCase(account.status())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.auth.account_disabled", "Account is disabled");
        }
        recordAudit(account.id(), DEFAULT_TENANT_ID, "auth.otp_login", account.id(), "ok", "{\"channel\":\"" + channel + "\"}");
        return authService.issueSessionTokensForAccount(account);
    }

    public QrHandoffCreatedView createQrHandoff(String creatorAccountIdOrNull) {
        long now = Instant.now().toEpochMilli();
        long expiresAt = now + policy.qrHandoffTtlSeconds() * 1000L;
        String id = "qrh_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String scanToken = randomUrlToken(24);
        String pollSecret = randomUrlToken(24);
        qrRepository.save(new QrLoginHandoff(
                id,
                trimToNull(creatorAccountIdOrNull),
                null,
                AuthApplicationService.sha256Hex(scanToken),
                AuthApplicationService.sha256Hex(pollSecret),
                "pending",
                null,
                null,
                null,
                expiresAt,
                now,
                now
        ));
        String qrPayload = "mateone://auth/qr?handoffId=" + id + "&scanToken=" + scanToken;
        return new QrHandoffCreatedView(id, scanToken, pollSecret, qrPayload, "pending", expiresAt);
    }

    public QrHandoffStateView claimQrHandoff(String handoffId, ClaimQrHandoffCommand cmd) {
        if (cmd == null || isBlank(cmd.scanToken())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.qr_invalid", "scanToken is required");
        }
        long now = Instant.now().toEpochMilli();
        QrLoginHandoff h = requireHandoff(handoffId);
        if (h.expiresAt() <= now) {
            QrLoginHandoff expired = updateHandoffStatus(h, "expired", h.approvedAccountId(), now);
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.qr_expired", "QR login handoff expired");
        }
        if (!"pending".equals(h.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.auth.qr_state", "QR login handoff is no longer pending");
        }
        if (!constantTimeEquals(h.scanTokenHash(), AuthApplicationService.sha256Hex(cmd.scanToken().trim()))) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.qr_invalid", "Invalid scanToken");
        }
        String pollHash = isBlank(cmd.pollSecretHash()) ? h.pollSecretHash() : cmd.pollSecretHash().trim();
        QrLoginHandoff updated = qrRepository.save(new QrLoginHandoff(
                h.id(),
                h.creatorAccountId(),
                h.approvedAccountId(),
                h.scanTokenHash(),
                pollHash,
                "claimed",
                truncate(trimToNull(cmd.deviceId()), 128),
                truncate(trimToNull(cmd.deviceName()), 128),
                truncate(trimToNull(cmd.platform()), 32),
                h.expiresAt(),
                h.createdAt(),
                now
        ));
        return toQrStateView(updated);
    }

    public QrHandoffStateView getQrHandoffState(String handoffId, String requesterAccountId) {
        long now = Instant.now().toEpochMilli();
        QrLoginHandoff h = requireHandoff(handoffId);
        if (h.creatorAccountId() != null && !h.creatorAccountId().equals(requesterAccountId)) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Not allowed to view this QR handoff");
        }
        if (h.expiresAt() <= now && !"consumed".equals(h.status()) && !"expired".equals(h.status())) {
            h = updateHandoffStatus(h, "expired", h.approvedAccountId(), now);
        }
        return toQrStateView(h);
    }

    public QrHandoffStateView decideQrHandoff(String handoffId, String approverAccountId, boolean approve) {
        long now = Instant.now().toEpochMilli();
        QrLoginHandoff h = requireHandoff(handoffId);
        if (h.expiresAt() <= now) {
            updateHandoffStatus(h, "expired", h.approvedAccountId(), now);
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.qr_expired", "QR login handoff expired");
        }
        if (h.creatorAccountId() != null && !h.creatorAccountId().equals(approverAccountId)) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Not allowed to decide this QR handoff");
        }
        if (!"claimed".equals(h.status()) && !"pending".equals(h.status())) {
            throw new DomainException(ErrorCode.CONFLICT, "error.auth.qr_state", "QR login handoff already decided");
        }
        String nextStatus = approve ? "approved" : "denied";
        String approvedAccount = approve ? approverAccountId : null;
        QrLoginHandoff updated = updateHandoffStatus(h, nextStatus, approvedAccount, now);
        recordAudit(approverAccountId, DEFAULT_TENANT_ID, "auth.qr_decision", h.id(), nextStatus, "{}");
        return toQrStateView(updated);
    }

    public QrHandoffPollView pollQrHandoff(String handoffId, String pollSecret) {
        if (isBlank(pollSecret)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.qr_invalid", "pollSecret is required");
        }
        long now = Instant.now().toEpochMilli();
        QrLoginHandoff h = requireHandoff(handoffId);
        if (!constantTimeEquals(h.pollSecretHash(), AuthApplicationService.sha256Hex(pollSecret.trim()))) {
            throw new DomainException(ErrorCode.UNAUTHORIZED, "error.auth.qr_invalid", "Invalid pollSecret");
        }
        if (h.expiresAt() <= now && !"consumed".equals(h.status()) && !"expired".equals(h.status())) {
            h = updateHandoffStatus(h, "expired", h.approvedAccountId(), now);
            return new QrHandoffPollView(h.id(), "expired", null);
        }
        if (!"approved".equals(h.status())) {
            return new QrHandoffPollView(h.id(), h.status(), null);
        }
        if (h.approvedAccountId() == null) {
            return new QrHandoffPollView(h.id(), "expired", null);
        }
        Account account = accountRepository.findById(h.approvedAccountId())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        if (!"active".equalsIgnoreCase(account.status())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.auth.account_disabled", "Account is disabled");
        }
        updateHandoffStatus(h, "consumed", h.approvedAccountId(), now);
        recordAudit(account.id(), DEFAULT_TENANT_ID, "auth.qr_exchange", h.id(), "ok", "{}");
        return new QrHandoffPollView(h.id(), "approved", authService.issueSessionTokensForAccount(account));
    }

    public List<AccountMembershipView> listMemberships(String accountId, String activeTenantId) {
        String active = isBlank(activeTenantId) ? DEFAULT_TENANT_ID : activeTenantId.trim();
        List<AccountMembershipView> out = new ArrayList<>();
        boolean hasDefault = false;
        if (tenantRepository != null) {
            for (Tenant t : tenantRepository.findTenantsByAccountId(accountId)) {
                String role = tenantRepository.findMember(t.id(), accountId)
                        .map(WorkspaceMember::role)
                        .orElse("member");
                if (DEFAULT_TENANT_ID.equals(t.id())) {
                    hasDefault = true;
                }
                out.add(new AccountMembershipView(t.id(), t.slug(), t.name(), role, t.id().equals(active)));
            }
        }
        if (!hasDefault) {
            out.add(0, new AccountMembershipView(
                    DEFAULT_TENANT_ID, "personal", "Personal Workspace", "OWNER", DEFAULT_TENANT_ID.equals(active)
            ));
        }
        return out;
    }

    public AuthApplicationService.AuthTokensResult exchangeMembershipToken(String accountId, String rawTenantId) {
        String tenantId = isBlank(rawTenantId) ? DEFAULT_TENANT_ID : rawTenantId.trim();
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.account_not_found", "Account not found"));
        if (!"active".equalsIgnoreCase(account.status())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.auth.account_disabled", "Account is disabled");
        }
        if (!DEFAULT_TENANT_ID.equals(tenantId)) {
            if (tenantRepository == null || tenantRepository.findMember(tenantId, accountId).isEmpty()) {
                throw new DomainException(ErrorCode.FORBIDDEN, "error.tenant.not_a_member", "Account is not a member of the target tenant");
            }
        }
        recordAudit(accountId, tenantId, "auth.membership_exchange", tenantId, "ok", "{}");
        return authService.issueScopedTokensForAccount(account, tenantId);
    }

    private Account resolveOrCreateAccountForOtp(String channel, String target, String displayName, String locale, long now) {
        if ("email".equals(channel)) {
            Optional<Account> existing = accountRepository.findByEmail(target);
            if (existing.isPresent()) {
                return existing.get();
            }
        } else {
            String phoneUser = "p_" + AuthApplicationService.sha256Hex(target).substring(0, 12);
            Optional<Account> existing = accountRepository.findByUsername(phoneUser);
            if (existing.isPresent()) {
                return existing.get();
            }
        }
        String accountId = "acc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String username;
        String email;
        if ("email".equals(channel)) {
            String base = target.substring(0, target.indexOf('@')).replaceAll("[^a-zA-Z0-9._-]", "");
            if (base.isBlank()) base = "user";
            username = accountRepository.existsByUsername(base) ? base + "_" + accountId.substring(4, 10) : base;
            email = target;
        } else {
            username = "p_" + AuthApplicationService.sha256Hex(target).substring(0, 12);
            email = null;
        }
        String resolvedName = isBlank(displayName) ? username : displayName.trim();
        LocaleCode localeCode = LocaleCode.fromCode(locale);
        Account created = accountRepository.save(new Account(
                accountId,
                username,
                email,
                passwordHasher.hash(randomUrlToken(24)),
                resolvedName,
                policy.region(),
                localeCode,
                ThemeMode.LIGHT,
                "quiet-mineral",
                false,
                "active",
                "user",
                now,
                now,
                1
        ));
        if (appearanceRepository != null) {
            appearanceRepository.save(new AppearancePreference(
                    accountId, localeCode, ThemeMode.LIGHT, "quiet-mineral", null, now
            ));
        }
        return created;
    }

    private QrLoginHandoff requireHandoff(String handoffId) {
        if (isBlank(handoffId)) {
            throw new DomainException(ErrorCode.NOT_FOUND, "error.auth.qr_not_found", "QR handoff not found");
        }
        return qrRepository.findById(handoffId.trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.auth.qr_not_found", "QR handoff not found"));
    }

    private QrLoginHandoff updateHandoffStatus(QrLoginHandoff h, String status, String approvedAccountId, long now) {
        return qrRepository.save(new QrLoginHandoff(
                h.id(),
                h.creatorAccountId(),
                approvedAccountId,
                h.scanTokenHash(),
                h.pollSecretHash(),
                status,
                h.claimerDeviceId(),
                h.claimerDeviceName(),
                h.claimerPlatform(),
                h.expiresAt(),
                h.createdAt(),
                now
        ));
    }

    private void recordAudit(String actorId, String tenantId, String action, String resourceId, String outcome, String detailJson) {
        if (auditService == null) {
            return;
        }
        try {
            auditService.appendLog(actorId, new AuditApplicationService.AppendAuditCommand(
                    tenantId, action, "auth", resourceId, outcome, detailJson
            ));
        } catch (Exception ignored) {
            // Keep auth flows resilient
        }
    }

    private static SsoConnectionView toSsoView(SsoConnection c) {
        return new SsoConnectionView(
                c.id(), c.tenantId(), c.orgSlug(), c.emailDomain(), c.providerType(),
                c.displayName(), c.issuerUrl(), c.authorizationUrl(), c.clientId(), c.region(), c.enabled()
        );
    }

    private static QrHandoffStateView toQrStateView(QrLoginHandoff h) {
        return new QrHandoffStateView(
                h.id(), h.status(), h.claimerDeviceId(), h.claimerDeviceName(), h.claimerPlatform(), h.expiresAt()
        );
    }

    private static String normalizeChannel(String raw) {
        String c = (raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT));
        if (!"email".equals(c) && !"phone".equals(c)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.otp_channel", "channel must be 'email' or 'phone'");
        }
        return c;
    }

    private static String normalizeOtpTarget(String channel, String rawTarget) {
        if ("email".equals(channel)) {
            return normalizeEmail(rawTarget);
        }
        String phone = rawTarget == null ? "" : rawTarget.trim().replaceAll("[\\s-]", "");
        if (!PHONE_PATTERN.matcher(phone).matches()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.invalid_phone", "Invalid phone number format");
        }
        return phone;
    }

    private static String normalizeEmail(String raw) {
        String email = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if (!EMAIL_PATTERN.matcher(email).matches()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.auth.invalid_email", "Invalid email address format");
        }
        return email;
    }

    private static String maskTarget(String channel, String target) {
        if ("email".equals(channel)) {
            int at = target.indexOf('@');
            if (at <= 2) return "***" + target.substring(at);
            return target.substring(0, 2) + "***" + target.substring(at);
        }
        if (target.length() <= 6) return "****";
        return target.substring(0, 3) + "****" + target.substring(target.length() - 4);
    }

    private static String randomUrlToken(int numBytes) {
        byte[] buf = new byte[numBytes];
        SECURE_RANDOM.nextBytes(buf);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(buf);
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) {
            return false;
        }
        return MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8),
                b.getBytes(StandardCharsets.UTF_8)
        );
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String trimToNull(String s) {
        if (s == null || s.isBlank()) {
            return null;
        }
        return s.trim();
    }

    private static String truncate(String s, int max) {
        if (s == null || s.length() <= max) {
            return s;
        }
        return s.substring(0, max);
    }
}
