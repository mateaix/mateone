package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.domain.security.SecurityAuditLog;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/audit")
public class AuditLogController {

    private final AuditApplicationService auditService;

    public AuditLogController(AuditApplicationService auditService) {
        this.auditService = auditService;
    }

    @GetMapping("/logs")
    public ApiResponse<List<SecurityAuditLog>> listLogs(@RequestParam("tenantId") String tenantId) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(auditService.listLogs(tenantId));
    }

    @PostMapping("/logs")
    public ApiResponse<SecurityAuditLog> appendLog(
            @RequestBody AuditApplicationService.AppendAuditCommand cmd
    ) {
        return ApiResponse.ok(auditService.appendLog(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/verify")
    public ApiResponse<AuditApplicationService.AuditVerificationResult> verifyIntegrity(
            @RequestParam("tenantId") String tenantId
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(auditService.verifyIntegrity(tenantId));
    }
}
