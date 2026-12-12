package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.tenant.TenantApplicationService;
import vip.mate.mateone.domain.tenant.Tenant;
import vip.mate.mateone.domain.tenant.WorkspaceMember;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/tenants")
public class TenantController {

    private final TenantApplicationService tenantService;

    public TenantController(TenantApplicationService tenantService) {
        this.tenantService = tenantService;
    }

    @PostMapping
    public ApiResponse<Tenant> createTenant(@RequestBody TenantApplicationService.CreateTenantCommand cmd) {
        return ApiResponse.ok(tenantService.createTenant(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping
    public ApiResponse<List<Tenant>> listMyTenants() {
        return ApiResponse.ok(tenantService.listMyTenants(AuthContext.requireAccountId()));
    }

    @GetMapping("/{tenantId}")
    public ApiResponse<Tenant> getTenant(@PathVariable("tenantId") String tenantId) {
        return ApiResponse.ok(tenantService.getTenant(AuthContext.requireAccountId(), tenantId));
    }

    @GetMapping("/{tenantId}/members")
    public ApiResponse<List<WorkspaceMember>> listMembers(@PathVariable("tenantId") String tenantId) {
        return ApiResponse.ok(tenantService.listMembers(AuthContext.requireAccountId(), tenantId));
    }

    @PostMapping("/{tenantId}/members")
    public ApiResponse<WorkspaceMember> addMember(
            @PathVariable("tenantId") String tenantId,
            @RequestBody TenantApplicationService.AddMemberCommand cmd
    ) {
        return ApiResponse.ok(tenantService.addMember(AuthContext.requireAccountId(), tenantId, cmd));
    }

    @PatchMapping("/{tenantId}/members/{accountId}")
    public ApiResponse<WorkspaceMember> updateMemberRole(
            @PathVariable("tenantId") String tenantId,
            @PathVariable("accountId") String accountId,
            @RequestBody TenantApplicationService.UpdateMemberRoleCommand cmd
    ) {
        return ApiResponse.ok(tenantService.updateMemberRole(AuthContext.requireAccountId(), tenantId, accountId, cmd));
    }

    @DeleteMapping("/{tenantId}/members/{accountId}")
    public ApiResponse<Void> removeMember(
            @PathVariable("tenantId") String tenantId,
            @PathVariable("accountId") String accountId
    ) {
        tenantService.removeMember(AuthContext.requireAccountId(), tenantId, accountId);
        return ApiResponse.ok(null);
    }
}
