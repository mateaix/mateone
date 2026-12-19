package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.automation.EnterpriseAutomationApplicationService;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/enterprise")
public class EnterpriseAutomationController {

    private final EnterpriseAutomationApplicationService automationService;

    public EnterpriseAutomationController(EnterpriseAutomationApplicationService automationService) {
        this.automationService = automationService;
    }

    @GetMapping("/pipelines")
    public ApiResponse<List<EnterpriseAutomationApplicationService.PipelineTemplate>> listPipelines() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(automationService.listPipelines());
    }

    @PostMapping("/pipelines/{pipelineId}/trigger")
    public ApiResponse<EnterpriseAutomationApplicationService.PipelineRunRecord> triggerPipeline(
            @PathVariable("pipelineId") String pipelineId,
            @RequestBody(required = false) EnterpriseAutomationApplicationService.TriggerPipelineCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(automationService.triggerPipeline(pipelineId, cmd));
    }

    @GetMapping("/pipelines/runs")
    public ApiResponse<List<EnterpriseAutomationApplicationService.PipelineRunRecord>> listRuns() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(automationService.listRuns());
    }

    @GetMapping("/approvals")
    public ApiResponse<List<EnterpriseAutomationApplicationService.ImApprovalCard>> listApprovals(
            @RequestParam(value = "status", required = false) String status
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(automationService.listApprovals(status));
    }

    @PostMapping("/approvals")
    public ApiResponse<EnterpriseAutomationApplicationService.ImApprovalCard> createApproval(
            @RequestBody EnterpriseAutomationApplicationService.CreateApprovalCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(automationService.createApproval(cmd));
    }

    @PostMapping("/approvals/{approvalId}/decide")
    public ApiResponse<EnterpriseAutomationApplicationService.ImApprovalCard> decideApproval(
            @PathVariable("approvalId") String approvalId,
            @RequestBody EnterpriseAutomationApplicationService.DecideApprovalCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(automationService.decideApproval(approvalId, cmd));
    }

    @PostMapping("/pipelines/reset-history")
    public ApiResponse<Map<String, Boolean>> resetHistory() {
        AuthContext.requireAccountId();
        automationService.resetHistory();
        return ApiResponse.ok(Map.of("reset", true));
    }
}
