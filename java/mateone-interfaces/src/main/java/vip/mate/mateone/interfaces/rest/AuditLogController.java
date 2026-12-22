package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.domain.identity.WorkspaceRole;
import vip.mate.mateone.domain.security.SecurityAuditLog;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/audit")
public class AuditLogController {

    private final AuditApplicationService auditService;
    private final EnterpriseTenantAccessGuard accessGuard;

    public AuditLogController(
            AuditApplicationService auditService,
            EnterpriseTenantAccessGuard accessGuard
    ) {
        this.auditService = auditService;
        this.accessGuard = accessGuard;
    }

    @GetMapping("/logs")
    public ApiResponse<List<SecurityAuditLog>> listLogs(@RequestParam("tenantId") String tenantId) {
        var principal = AuthContext.require();
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.AUDIT_READ);
        return ApiResponse.ok(auditService.listLogs(tenantId));
    }

    @PostMapping("/logs")
    public ApiResponse<SecurityAuditLog> appendLog(
            @RequestBody AuditApplicationService.AppendAuditCommand cmd
    ) {
        var principal = AuthContext.require();
        String tenantId = cmd != null ? cmd.tenantId() : null;
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.SESSION_RUN);
        return ApiResponse.ok(auditService.appendLog(principal.accountId(), cmd));
    }

    @GetMapping("/verify")
    public ApiResponse<AuditApplicationService.AuditVerificationResult> verifyIntegrity(
            @RequestParam("tenantId") String tenantId
    ) {
        var principal = AuthContext.require();
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.AUDIT_READ);
        return ApiResponse.ok(auditService.verifyIntegrity(tenantId));
    }
}
