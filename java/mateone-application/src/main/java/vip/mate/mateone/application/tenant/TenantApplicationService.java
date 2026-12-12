package vip.mate.mateone.application.tenant;

import vip.mate.mateone.domain.identity.RbacGuard;
import vip.mate.mateone.domain.identity.ScopedApiKey;
import vip.mate.mateone.domain.identity.ScopedApiKeyRepository;
import vip.mate.mateone.domain.identity.WorkspaceRole;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.tenant.Tenant;
import vip.mate.mateone.domain.tenant.TenantRepository;
import vip.mate.mateone.domain.tenant.WorkspaceMember;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public class TenantApplicationService {

    public record CreateTenantCommand(String slug, String name, String plan) {
    }

    public record AddMemberCommand(String accountId, String role) {
    }

    public record UpdateMemberRoleCommand(String role) {
    }

    public record IssueApiKeyCommand(String name, String scopesJson, Long expiresInDays) {
    }

    public record ApiKeyView(
            String id,
            String tenantId,
            String accountId,
            String name,
            String keyPrefix,
            String scopesJson,
            boolean revoked,
            Long expiresAt,
            long createdAt
    ) {
    }

    public record IssuedApiKeyReceipt(
            ApiKeyView key,
            String plaintextToken
    ) {
    }

    public record RbacCheckCommand(String permission, String requiredScope, String keyId) {
    }

    public record RbacCheckResult(boolean allowed, String role, String reason) {
    }

    private static final Set<String> VALID_ROLES = Set.of("OWNER", "ADMIN", "MEMBER", "VIEWER", "BOT");

    private final TenantRepository tenantRepository;
    private final ScopedApiKeyRepository apiKeyRepository;

    public TenantApplicationService(
            TenantRepository tenantRepository,
            ScopedApiKeyRepository apiKeyRepository
    ) {
        this.tenantRepository = tenantRepository;
        this.apiKeyRepository = apiKeyRepository;
    }

    public Tenant createTenant(String creatorAccountId, CreateTenantCommand cmd) {
        if (cmd == null || cmd.slug() == null || cmd.slug().isBlank()
                || cmd.name() == null || cmd.name().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "slug and name are required");
        }
        String slug = cmd.slug().trim().toLowerCase();
        if (tenantRepository.findTenantBySlug(slug).isPresent()) {
            throw new DomainException(ErrorCode.CONFLICT, "Tenant slug already exists: " + slug);
        }
        long now = Instant.now().toEpochMilli();
        String plan = (cmd.plan() == null || cmd.plan().isBlank()) ? "team" : cmd.plan().trim().toLowerCase();
        Tenant saved = tenantRepository.saveTenant(new Tenant(
                UUID.randomUUID().toString(),
                slug,
                cmd.name().trim(),
                plan,
                "active",
                creatorAccountId,
                now
        ));
        tenantRepository.saveMember(new WorkspaceMember(
                UUID.randomUUID().toString(),
                saved.id(),
                creatorAccountId,
                "OWNER",
                "active",
                now
        ));
        return saved;
    }

    public List<Tenant> listMyTenants(String accountId) {
        return tenantRepository.findTenantsByAccountId(accountId);
    }

    public Tenant getTenant(String accountId, String tenantId) {
        requireMember(tenantId, accountId);
        return tenantRepository.findTenantById(tenantId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Tenant not found: " + tenantId));
    }

    public WorkspaceMember addMember(String actorAccountId, String tenantId, AddMemberCommand cmd) {
        WorkspaceMember actor = requireMember(tenantId, actorAccountId);
        if (!RbacGuard.checkPermission(actor.role(), WorkspaceRole.Permission.MEMBER_MANAGE)) {
            throw new DomainException(ErrorCode.FORBIDDEN, "Only OWNER or ADMIN can add workspace members");
        }
        if (cmd == null || cmd.accountId() == null || cmd.accountId().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "accountId is required");
        }
        String role = normalizeRole(cmd.role());
        if (tenantRepository.findMember(tenantId, cmd.accountId().trim()).isPresent()) {
            throw new DomainException(ErrorCode.CONFLICT, "Account is already a member of this workspace");
        }
        return tenantRepository.saveMember(new WorkspaceMember(
                UUID.randomUUID().toString(),
                tenantId,
                cmd.accountId().trim(),
                role,
                "active",
                Instant.now().toEpochMilli()
        ));
    }

    public List<WorkspaceMember> listMembers(String actorAccountId, String tenantId) {
        requireMember(tenantId, actorAccountId);
        return tenantRepository.findMembersByTenantId(tenantId);
    }

    public WorkspaceMember updateMemberRole(
            String actorAccountId,
            String tenantId,
            String targetAccountId,
            UpdateMemberRoleCommand cmd
    ) {
        WorkspaceMember actor = requireMember(tenantId, actorAccountId);
        if (!RbacGuard.checkPermission(actor.role(), WorkspaceRole.Permission.MEMBER_MANAGE)) {
            throw new DomainException(ErrorCode.FORBIDDEN, "Only OWNER or ADMIN can update member roles");
        }
        WorkspaceMember target = tenantRepository.findMember(tenantId, targetAccountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Workspace member not found"));
        String role = normalizeRole(cmd == null ? null : cmd.role());
        return tenantRepository.saveMember(target.withRole(role));
    }

    public void removeMember(String actorAccountId, String tenantId, String targetAccountId) {
        WorkspaceMember actor = requireMember(tenantId, actorAccountId);
        if (!RbacGuard.checkPermission(actor.role(), WorkspaceRole.Permission.MEMBER_MANAGE)) {
            throw new DomainException(ErrorCode.FORBIDDEN, "Only OWNER or ADMIN can remove members");
        }
        tenantRepository.deleteMember(tenantId, targetAccountId);
    }

    public IssuedApiKeyReceipt issueScopedApiKey(String actorAccountId, String tenantId, IssueApiKeyCommand cmd) {
        WorkspaceMember actor = requireMember(tenantId, actorAccountId);
        if (!RbacGuard.checkPermission(actor.role(), WorkspaceRole.Permission.SESSION_RUN)) {
            throw new DomainException(ErrorCode.FORBIDDEN, "Role cannot issue scoped API keys");
        }
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "API key name is required");
        }
        String rawSecret = "mo_live_" + UUID.randomUUID().toString().replace("-", "");
        String prefix = rawSecret.substring(0, 15);
        long now = Instant.now().toEpochMilli();
        Long expiresAt = (cmd.expiresInDays() != null && cmd.expiresInDays() > 0)
                ? now + cmd.expiresInDays() * 86_400_000L
                : null;
        String scopes = (cmd.scopesJson() == null || cmd.scopesJson().isBlank())
                ? "[\"sessions:read\",\"sessions:write\"]"
                : cmd.scopesJson().trim();
        ScopedApiKey saved = apiKeyRepository.save(new ScopedApiKey(
                UUID.randomUUID().toString(),
                tenantId,
                actorAccountId,
                cmd.name().trim(),
                prefix,
                sha256Hex(rawSecret),
                scopes,
                false,
                expiresAt,
                now
        ));
        return new IssuedApiKeyReceipt(toKeyView(saved), rawSecret);
    }

    public List<ApiKeyView> listScopedApiKeys(String actorAccountId, String tenantId) {
        requireMember(tenantId, actorAccountId);
        return apiKeyRepository.findByTenantId(tenantId).stream()
                .map(TenantApplicationService::toKeyView)
                .toList();
    }

    public void revokeScopedApiKey(String actorAccountId, String tenantId, String keyId) {
        WorkspaceMember actor = requireMember(tenantId, actorAccountId);
        if (!RbacGuard.checkPermission(actor.role(), WorkspaceRole.Permission.MEMBER_MANAGE)
                && !actorAccountId.equals(actor.accountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "Not allowed to revoke API key");
        }
        ScopedApiKey existing = apiKeyRepository.findByIdAndTenantId(keyId, tenantId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "API key not found: " + keyId));
        apiKeyRepository.save(existing.withRevoked(true));
    }

    public RbacCheckResult checkRbac(String actorAccountId, String tenantId, RbacCheckCommand cmd) {
        WorkspaceMember actor = requireMember(tenantId, actorAccountId);
        WorkspaceRole.Permission perm = WorkspaceRole.Permission.READ_ONLY;
        if (cmd != null && cmd.permission() != null && !cmd.permission().isBlank()) {
            try {
                perm = WorkspaceRole.Permission.valueOf(cmd.permission().trim().toUpperCase());
            } catch (IllegalArgumentException ex) {
                return new RbacCheckResult(false, actor.role(), "Unknown permission: " + cmd.permission());
            }
        }
        if (!RbacGuard.checkPermission(actor.role(), perm)) {
            return new RbacCheckResult(false, actor.role(), "Role " + actor.role() + " lacks permission " + perm);
        }
        if (cmd != null && cmd.keyId() != null && !cmd.keyId().isBlank()) {
            ScopedApiKey key = apiKeyRepository.findByIdAndTenantId(cmd.keyId().trim(), tenantId)
                    .orElse(null);
            if (key == null || key.revoked()) {
                return new RbacCheckResult(false, actor.role(), "API key is missing or revoked");
            }
            if (!RbacGuard.checkScope(key.scopesJson(), cmd.requiredScope())) {
                return new RbacCheckResult(false, actor.role(), "API key lacks required scope " + cmd.requiredScope());
            }
        }
        return new RbacCheckResult(true, actor.role(), "allowed");
    }

    private WorkspaceMember requireMember(String tenantId, String accountId) {
        return tenantRepository.findMember(tenantId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.FORBIDDEN, "Not a member of tenant: " + tenantId));
    }

    private static String normalizeRole(String raw) {
        String role = (raw == null || raw.isBlank()) ? "MEMBER" : raw.trim().toUpperCase();
        if (!VALID_ROLES.contains(role)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Unsupported workspace role: " + raw);
        }
        return role;
    }

    private static ApiKeyView toKeyView(ScopedApiKey key) {
        return new ApiKeyView(
                key.id(),
                key.tenantId(),
                key.accountId(),
                key.name(),
                key.keyPrefix(),
                key.scopesJson(),
                key.revoked(),
                key.expiresAt(),
                key.createdAt()
        );
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
