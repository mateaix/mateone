package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.sharing.CloudSharingApplicationService;
import vip.mate.mateone.domain.sharing.BotDeviceBinding;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class CloudSharingController {

    private final CloudSharingApplicationService sharingService;

    public CloudSharingController(CloudSharingApplicationService sharingService) {
        this.sharingService = sharingService;
    }

    @PostMapping("/sharing/grants")
    public ApiResponse<CloudSharingApplicationService.GrantCreationResult> createGrant(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestBody CloudSharingApplicationService.CreateGrantCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(sharingService.createGrant(
                principal.accountId(),
                principal.effectiveTenantId(headerTenantId),
                cmd
        ));
    }

    @GetMapping("/sharing/grants/owned")
    public ApiResponse<List<CloudSharingApplicationService.GrantView>> listOwnedGrants() {
        return ApiResponse.ok(sharingService.listOwnedGrants(AuthContext.requireAccountId()));
    }

    @GetMapping("/sharing/grants/received")
    public ApiResponse<List<CloudSharingApplicationService.GrantView>> listReceivedGrants() {
        return ApiResponse.ok(sharingService.listReceivedGrants(AuthContext.requireAccountId()));
    }

    @PostMapping("/sharing/grants/{id}/revoke")
    public ApiResponse<CloudSharingApplicationService.GrantView> revokeGrant(@PathVariable("id") String id) {
        return ApiResponse.ok(sharingService.revokeGrant(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/sharing/authorize")
    public ApiResponse<CloudSharingApplicationService.AccessAuthorizationView> authorizeAccess(
            @RequestBody CloudSharingApplicationService.AuthorizeAccessCommand cmd
    ) {
        return ApiResponse.ok(sharingService.authorizeAccess(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/sharing/invitations/{token}")
    public ApiResponse<CloudSharingApplicationService.InvitationPreview> resolveInvitation(
            @PathVariable("token") String token
    ) {
        return ApiResponse.ok(sharingService.resolveInvitation(token));
    }

    @PostMapping("/sharing/invitations/{token}/claim")
    public ApiResponse<CloudSharingApplicationService.GrantView> claimInvitation(
            @PathVariable("token") String token
    ) {
        AuthContext.Principal principal = AuthContext.get();
        String claimerAccountId = principal != null ? principal.accountId() : null;
        return ApiResponse.ok(sharingService.claimGrant(claimerAccountId, token));
    }

    @PutMapping("/bots/{botId}/device-binding")
    public ApiResponse<CloudSharingApplicationService.BotBindingResult> bindBotDevice(
            @PathVariable("botId") String botId,
            @RequestBody CloudSharingApplicationService.BindBotDeviceCommand cmd
    ) {
        return ApiResponse.ok(sharingService.bindBotDevice(AuthContext.requireAccountId(), botId, cmd));
    }

    @GetMapping("/bots/{botId}/device-binding")
    public ApiResponse<BotDeviceBinding> resolveBotDevice(@PathVariable("botId") String botId) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(sharingService.resolveBotDevice(botId));
    }

    @GetMapping("/bots/device-bindings")
    public ApiResponse<List<BotDeviceBinding>> listBotBindings() {
        return ApiResponse.ok(sharingService.listBotBindings(AuthContext.requireAccountId()));
    }
}
