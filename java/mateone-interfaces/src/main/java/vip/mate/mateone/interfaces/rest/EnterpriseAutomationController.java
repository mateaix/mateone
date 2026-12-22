package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.automation.EnterpriseAutomationApplicationService;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.domain.identity.WorkspaceRole;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/enterprise")
public class EnterpriseAutomationController {

    private final EnterpriseAutomationApplicationService automationService;
    private final EnterpriseTenantAccessGuard accessGuard;

    public EnterpriseAutomationController(
            EnterpriseAutomationApplicationService automationService,
            EnterpriseTenantAccessGuard accessGuard
    ) {
        this.automationService = automationService;
        this.accessGuard = accessGuard;
    }

    private String authorize(String headerTenantId, String paramTenantId, WorkspaceRole.Permission permission) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, permission);
        return tenantId;
    }

    @GetMapping("/pipelines")
    public ApiResponse<List<EnterpriseAutomationApplicationService.PipelineTemplate>> listPipelines(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId
    ) {
        authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.READ_ONLY);
        return ApiResponse.ok(automationService.listPipelines());
    }

    @PostMapping("/pipelines/{pipelineId}/trigger")
    public ApiResponse<EnterpriseAutomationApplicationService.PipelineRunRecord> triggerPipeline(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @PathVariable("pipelineId") String pipelineId,
            @RequestBody(required = false) EnterpriseAutomationApplicationService.TriggerPipelineCommand cmd
    ) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.WORKFLOW_WRITE);
        return ApiResponse.ok(automationService.triggerPipeline(tenantId, principal.accountId(), pipelineId, cmd));
    }

    @GetMapping("/pipelines/runs")
    public ApiResponse<List<EnterpriseAutomationApplicationService.PipelineRunRecord>> listRuns(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.READ_ONLY);
        return ApiResponse.ok(automationService.listRuns(tenantId));
    }

    @GetMapping("/approvals")
    public ApiResponse<List<EnterpriseAutomationApplicationService.ImApprovalCard>> listApprovals(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestParam(value = "status", required = false) String status
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.READ_ONLY);
        return ApiResponse.ok(automationService.listApprovals(tenantId, status));
    }

    @PostMapping("/approvals")
    public ApiResponse<EnterpriseAutomationApplicationService.ImApprovalCard> createApproval(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @RequestBody EnterpriseAutomationApplicationService.CreateApprovalCommand cmd
    ) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.WORKFLOW_WRITE);
        return ApiResponse.ok(automationService.createApproval(tenantId, principal.accountId(), cmd));
    }

    @PostMapping("/approvals/{approvalId}/decide")
    public ApiResponse<EnterpriseAutomationApplicationService.ImApprovalCard> decideApproval(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId,
            @PathVariable("approvalId") String approvalId,
            @RequestBody EnterpriseAutomationApplicationService.DecideApprovalCommand cmd
    ) {
        var principal = AuthContext.require();
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(headerTenantId, paramTenantId);
        accessGuard.requirePermission(principal.accountId(), principal.role(), tenantId, WorkspaceRole.Permission.WORKFLOW_WRITE);
        return ApiResponse.ok(automationService.decideApproval(tenantId, principal.accountId(), approvalId, cmd));
    }

    @PostMapping("/pipelines/reset-history")
    public ApiResponse<Map<String, Boolean>> resetHistory(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestParam(value = "tenantId", required = false) String paramTenantId
    ) {
        String tenantId = authorize(headerTenantId, paramTenantId, WorkspaceRole.Permission.MEMBER_MANAGE);
        automationService.resetHistory(tenantId);
        return ApiResponse.ok(Map.of("reset", true));
    }
}
