package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.tenant.EnterpriseGovernanceApplicationService;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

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
}
