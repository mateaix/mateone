package vip.mate.mateone.interfaces.rest;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.release.ClientReleaseControlApplicationService;
import vip.mate.mateone.domain.release.ClientRelease;
import vip.mate.mateone.domain.release.CloudFeatureFlag;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
public class ClientReleaseControlController {

    private final ClientReleaseControlApplicationService releaseControlService;

    public ClientReleaseControlController(ClientReleaseControlApplicationService releaseControlService) {
        this.releaseControlService = releaseControlService;
    }

    /**
     * Public Tauri v2 Updater endpoint.
     * Returns raw manifest JSON on 200 OK or 204 No Content when client is up-to-date.
     */
    @GetMapping("/api/v1/updates/{target}/{arch}/{currentVersion}")
    public ResponseEntity<ClientReleaseControlApplicationService.TauriUpdateManifest> checkUpdate(
            @PathVariable("target") String target,
            @PathVariable("arch") String arch,
            @PathVariable("currentVersion") String currentVersion,
            @RequestParam(value = "channel", required = false, defaultValue = "stable") String channel,
            @RequestParam(value = "deviceId", required = false) String deviceId
    ) {
        AuthContext.Principal principal = AuthContext.get();
        String bucketKey = (deviceId != null && !deviceId.isBlank())
                ? deviceId.trim()
                : (principal != null ? principal.accountId() : "anonymous");
        return releaseControlService.checkUpdate(channel, target, arch, currentVersion, bucketKey)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @GetMapping("/api/v1/admin/feature-flags")
    public ApiResponse<List<CloudFeatureFlag>> listFeatureFlags() {
        requireAdmin();
        return ApiResponse.ok(releaseControlService.listFlags());
    }

    @PutMapping("/api/v1/admin/feature-flags/{flagKey}")
    public ApiResponse<CloudFeatureFlag> upsertFeatureFlag(
            @PathVariable("flagKey") String flagKey,
            @RequestBody ClientReleaseControlApplicationService.UpsertFeatureFlagCommand cmd
    ) {
        AuthContext.Principal admin = requireAdmin();
        return ApiResponse.ok(releaseControlService.upsertFlag(admin.accountId(), flagKey, cmd));
    }

    @DeleteMapping("/api/v1/admin/feature-flags/{flagKey}")
    public ApiResponse<Void> deleteFeatureFlag(@PathVariable("flagKey") String flagKey) {
        AuthContext.Principal admin = requireAdmin();
        releaseControlService.deleteFlag(admin.accountId(), flagKey);
        return ApiResponse.ok(null);
    }

    @GetMapping("/api/v1/admin/releases")
    public ApiResponse<List<ClientRelease>> listReleases(
            @RequestParam(value = "channel", required = false) String channel
    ) {
        requireAdmin();
        return ApiResponse.ok(releaseControlService.listReleases(channel));
    }

    @PostMapping("/api/v1/admin/releases")
    public ApiResponse<ClientRelease> publishRelease(
            @RequestBody ClientReleaseControlApplicationService.PublishClientReleaseCommand cmd
    ) {
        AuthContext.Principal admin = requireAdmin();
        return ApiResponse.ok(releaseControlService.publishRelease(admin.accountId(), cmd));
    }

    @DeleteMapping("/api/v1/admin/releases/{id}")
    public ApiResponse<Void> deleteRelease(@PathVariable("id") String id) {
        AuthContext.Principal admin = requireAdmin();
        releaseControlService.deleteRelease(admin.accountId(), id);
        return ApiResponse.ok(null);
    }

    private static AuthContext.Principal requireAdmin() {
        AuthContext.Principal p = AuthContext.require();
        if (!p.isAdmin()) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Admin role required");
        }
        return p;
    }
}
