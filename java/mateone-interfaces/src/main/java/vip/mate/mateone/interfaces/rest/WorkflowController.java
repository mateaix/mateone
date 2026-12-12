package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.workflow.WorkflowApplicationService;
import vip.mate.mateone.domain.workflow.WorkflowDag;
import vip.mate.mateone.domain.workflow.WorkflowRun;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/workflows")
public class WorkflowController {

    private final WorkflowApplicationService workflowService;

    public WorkflowController(WorkflowApplicationService workflowService) {
        this.workflowService = workflowService;
    }

    @GetMapping
    public ApiResponse<List<WorkflowDag>> listDags() {
        return ApiResponse.ok(workflowService.listDags(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<WorkflowDag> createDag(
            @RequestBody WorkflowApplicationService.CreateDagCommand cmd
    ) {
        return ApiResponse.ok(workflowService.createDag(AuthContext.requireAccountId(), cmd));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteDag(@PathVariable("id") String id) {
        workflowService.deleteDag(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/{id}/runs")
    public ApiResponse<WorkflowApplicationService.WorkflowRunView> startRun(@PathVariable("id") String id) {
        return ApiResponse.ok(workflowService.startRun(AuthContext.requireAccountId(), id));
    }

    @GetMapping("/{id}/runs")
    public ApiResponse<List<WorkflowRun>> listRuns(@PathVariable("id") String id) {
        return ApiResponse.ok(workflowService.listRuns(AuthContext.requireAccountId(), id));
    }

    @GetMapping("/runs/{runId}")
    public ApiResponse<WorkflowApplicationService.WorkflowRunView> getRun(@PathVariable("runId") String runId) {
        return ApiResponse.ok(workflowService.getRun(AuthContext.requireAccountId(), runId));
    }

    @PostMapping("/runs/{runId}/nodes/{nodeId}/approve")
    public ApiResponse<WorkflowApplicationService.WorkflowRunView> approveNode(
            @PathVariable("runId") String runId,
            @PathVariable("nodeId") String nodeId,
            @RequestBody(required = false) WorkflowApplicationService.ApproveNodeCommand cmd
    ) {
        boolean approved = cmd == null || cmd.approved() == null || Boolean.TRUE.equals(cmd.approved());
        return ApiResponse.ok(workflowService.approveNode(AuthContext.requireAccountId(), runId, nodeId, approved));
    }
}
