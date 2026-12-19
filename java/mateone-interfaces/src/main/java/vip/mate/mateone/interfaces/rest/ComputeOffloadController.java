package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.device.ComputeOffloadApplicationService;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/enterprise/offload")
public class ComputeOffloadController {

    private final ComputeOffloadApplicationService offloadService;

    public ComputeOffloadController(ComputeOffloadApplicationService offloadService) {
        this.offloadService = offloadService;
    }

    @GetMapping("/jobs")
    public ApiResponse<List<ComputeOffloadApplicationService.OffloadJobRecord>> listJobs() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(offloadService.listJobs());
    }

    @PostMapping("/jobs")
    public ApiResponse<ComputeOffloadApplicationService.OffloadJobRecord> dispatchJob(
            @RequestBody ComputeOffloadApplicationService.DispatchOffloadCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(offloadService.dispatchJob(cmd));
    }

    @PostMapping("/jobs/{id}/complete")
    public ApiResponse<ComputeOffloadApplicationService.OffloadJobRecord> completeJob(@PathVariable("id") String id) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(offloadService.completeJob(id));
    }

    @PostMapping("/jobs/{id}/cancel")
    public ApiResponse<ComputeOffloadApplicationService.OffloadJobRecord> cancelJob(@PathVariable("id") String id) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(offloadService.cancelJob(id));
    }

    @PostMapping("/jobs/reset")
    public ApiResponse<Map<String, Boolean>> resetJobs() {
        AuthContext.requireAccountId();
        offloadService.resetJobs();
        return ApiResponse.ok(Map.of("reset", true));
    }
}
