package vip.mate.mateone.application.tenant;

import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.tenant.Tenant;
import vip.mate.mateone.domain.tenant.TenantRepository;
import vip.mate.mateone.domain.tenant.WorkspaceMember;

import java.time.Instant;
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

    private static final Set<String> VALID_ROLES = Set.of("OWNER", "ADMIN", "MEMBER", "VIEWER", "BOT");

    private final TenantRepository tenantRepository;

    public TenantApplicationService(TenantRepository tenantRepository) {
        this.tenantRepository = tenantRepository;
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
        if (!"OWNER".equals(actor.role()) && !"ADMIN".equals(actor.role())) {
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
        if (!"OWNER".equals(actor.role()) && !"ADMIN".equals(actor.role())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "Only OWNER or ADMIN can update member roles");
        }
        WorkspaceMember target = tenantRepository.findMember(tenantId, targetAccountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Workspace member not found"));
        String role = normalizeRole(cmd == null ? null : cmd.role());
        return tenantRepository.saveMember(target.withRole(role));
    }

    public void removeMember(String actorAccountId, String tenantId, String targetAccountId) {
        WorkspaceMember actor = requireMember(tenantId, actorAccountId);
        if (!"OWNER".equals(actor.role()) && !"ADMIN".equals(actor.role())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "Only OWNER or ADMIN can remove members");
        }
        tenantRepository.deleteMember(tenantId, targetAccountId);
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
}
