package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.tenant.EnterpriseGovernanceApplicationService;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/enterprise")
public class EnterpriseGovernanceController {

    private final EnterpriseGovernanceApplicationService governanceService;

    public EnterpriseGovernanceController(EnterpriseGovernanceApplicationService governanceService) {
        this.governanceService = governanceService;
    }

    @GetMapping("/governance-policy")
    public ApiResponse<EnterpriseGovernanceApplicationService.GovernancePolicySnapshot> getGovernancePolicy() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(governanceService.getPolicy());
    }

    @PutMapping("/governance-policy")
    public ApiResponse<EnterpriseGovernanceApplicationService.GovernancePolicySnapshot> updateGovernancePolicy(
            @RequestBody EnterpriseGovernanceApplicationService.UpdateGovernancePolicyCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(governanceService.updatePolicy(cmd));
    }

    @GetMapping("/shared-memories")
    public ApiResponse<List<EnterpriseGovernanceApplicationService.SharedMemoryItem>> listSharedMemories() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(governanceService.listSharedMemories());
    }

    @PostMapping("/shared-memories")
    public ApiResponse<EnterpriseGovernanceApplicationService.SharedMemoryItem> publishSharedMemory(
            @RequestBody EnterpriseGovernanceApplicationService.PublishSharedMemoryCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(governanceService.publishSharedMemory(cmd));
    }

    @DeleteMapping("/shared-memories/{id}")
    public ApiResponse<Map<String, Object>> deleteSharedMemory(@PathVariable("id") String id) {
        AuthContext.requireAccountId();
        boolean deleted = governanceService.deleteSharedMemory(id);
        return ApiResponse.ok(Map.of("deleted", deleted, "id", id));
    }
}
