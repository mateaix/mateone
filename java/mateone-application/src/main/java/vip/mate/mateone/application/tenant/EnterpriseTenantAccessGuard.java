package vip.mate.mateone.application.tenant;

import vip.mate.mateone.domain.identity.RbacGuard;
import vip.mate.mateone.domain.identity.WorkspaceRole;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.tenant.Tenant;
import vip.mate.mateone.domain.tenant.TenantRepository;
import vip.mate.mateone.domain.tenant.WorkspaceMember;

import java.util.List;
import java.util.Locale;

/**
 * Centralized tenant membership and RBAC permission guard for enterprise endpoints
 * (governance, automation, approvals, compute offload, audit logs, ROI).
 */
public class EnterpriseTenantAccessGuard {

    public static final String DEFAULT_TENANT_ID = "org-default";

    private final TenantRepository tenantRepository;

    public EnterpriseTenantAccessGuard(TenantRepository tenantRepository) {
        this.tenantRepository = tenantRepository;
    }

    public static String normalizeTenantId(String headerTenantId, String paramTenantId) {
        if (headerTenantId != null && !headerTenantId.isBlank()) {
            return headerTenantId.trim();
        }
        if (paramTenantId != null && !paramTenantId.isBlank()) {
            return paramTenantId.trim();
        }
        return DEFAULT_TENANT_ID;
    }

    public static String normalizeTenantId(String tenantId) {
        return (tenantId == null || tenantId.isBlank()) ? DEFAULT_TENANT_ID : tenantId.trim();
    }

    public void requirePermission(
            String accountId,
            String accountRole,
            String rawTenantId,
            WorkspaceRole.Permission permission
    ) {
        String tenantId = normalizeTenantId(rawTenantId);
        if (tenantRepository.findTenantById(tenantId).isPresent()) {
            WorkspaceMember member = tenantRepository.findMember(tenantId, accountId)
                    .orElseThrow(() -> new DomainException(
                            ErrorCode.FORBIDDEN,
                            "error.tenant.not_member",
                            "Not a member of this workspace"
                    ));
            if (!RbacGuard.checkPermission(member.role(), permission)) {
                throw new DomainException(
                        ErrorCode.FORBIDDEN,
                        ErrorCode.FORBIDDEN.messageKey(),
                        "Insufficient workspace role for this enterprise action"
                );
            }
            return;
        }

        // Unregistered or org-default scope: preserve standalone/local dev ergonomics
        // while still preventing VIEWER-only enterprise accounts from bypassing RBAC.
        if (permission != WorkspaceRole.Permission.READ_ONLY) {
            String normRole = accountRole == null ? "" : accountRole.trim().toLowerCase(Locale.ROOT);
            if ("viewer".equals(normRole) || "readonly".equals(normRole)) {
                throw new DomainException(
                        ErrorCode.FORBIDDEN,
                        ErrorCode.FORBIDDEN.messageKey(),
                        "Read-only accounts cannot modify enterprise resources"
                );
            }
            List<Tenant> memberships = tenantRepository.findTenantsByAccountId(accountId);
            if (!memberships.isEmpty()) {
                boolean anyAllowed = false;
                for (Tenant tenant : memberships) {
                    var memberOpt = tenantRepository.findMember(tenant.id(), accountId);
                    if (memberOpt.isPresent() && RbacGuard.checkPermission(memberOpt.get().role(), permission)) {
                        anyAllowed = true;
                        break;
                    }
                }
                if (!anyAllowed) {
                    throw new DomainException(
                            ErrorCode.FORBIDDEN,
                            ErrorCode.FORBIDDEN.messageKey(),
                            "Insufficient workspace role for this enterprise action"
                    );
                }
            }
        }
    }
}
