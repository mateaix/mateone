package vip.mate.mateone.interfaces.rest;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.publishing.CloudPublishingApplicationService;
import vip.mate.mateone.domain.publishing.CloudArtifactRevision;
import vip.mate.mateone.domain.publishing.CollabRelaySession;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class CloudPublishingController {

    public record RollbackArtifactRequest(int revisionNumber) {
    }

    public record RelayHeartbeatRequest(Integer activePeers) {
    }

    private final CloudPublishingApplicationService publishingService;

    public CloudPublishingController(CloudPublishingApplicationService publishingService) {
        this.publishingService = publishingService;
    }

    @PostMapping("/artifacts")
    public ApiResponse<CloudPublishingApplicationService.ArtifactPublishResult> publishArtifact(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestBody CloudPublishingApplicationService.PublishArtifactCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(publishingService.publishArtifact(
                principal.accountId(),
                principal.effectiveTenantId(headerTenantId),
                cmd
        ));
    }

    @GetMapping("/artifacts")
    public ApiResponse<List<CloudPublishingApplicationService.ArtifactView>> listOwnedArtifacts() {
        return ApiResponse.ok(publishingService.listOwnedArtifacts(AuthContext.requireAccountId()));
    }

    @GetMapping("/artifacts/{id}/revisions")
    public ApiResponse<List<CloudArtifactRevision>> listRevisions(@PathVariable("id") String id) {
        return ApiResponse.ok(publishingService.listRevisions(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/artifacts/{id}/rollback")
    public ApiResponse<CloudPublishingApplicationService.ArtifactView> rollbackArtifact(
            @PathVariable("id") String id,
            @RequestBody RollbackArtifactRequest req
    ) {
        return ApiResponse.ok(publishingService.rollbackArtifact(
                AuthContext.requireAccountId(),
                id,
                req.revisionNumber()
        ));
    }

    @PostMapping("/artifacts/{id}/unpublish")
    public ApiResponse<CloudPublishingApplicationService.ArtifactView> unpublishArtifact(@PathVariable("id") String id) {
        return ApiResponse.ok(publishingService.unpublishArtifact(AuthContext.requireAccountId(), id));
    }

    @GetMapping("/artifacts/public/{slug}")
    public ResponseEntity<ApiResponse<CloudPublishingApplicationService.ResolvedArtifactView>> resolvePublicArtifact(
            @PathVariable("slug") String slug,
            @RequestHeader(value = "X-Artifact-Passcode", required = false) String passcode
    ) {
        AuthContext.Principal principal = AuthContext.get();
        String requester = principal != null ? principal.accountId() : null;
        var resolved = publishingService.resolvePublicArtifact(slug, requester, passcode);
        return ResponseEntity.ok()
                .eTag("\"" + resolved.contentSha256() + "\"")
                .body(ApiResponse.ok(resolved));
    }

    @PostMapping("/collab/relay/sessions")
    public ApiResponse<CloudPublishingApplicationService.RelaySessionTokenView> openRelaySession(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestBody CloudPublishingApplicationService.OpenRelaySessionCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(publishingService.openRelaySession(
                principal.accountId(),
                principal.effectiveTenantId(headerTenantId),
                cmd
        ));
    }

    @GetMapping("/collab/relay/sessions")
    public ApiResponse<List<CollabRelaySession>> listRelaySessions() {
        return ApiResponse.ok(publishingService.listRelaySessions(AuthContext.requireAccountId()));
    }

    @PostMapping("/collab/relay/rooms/{roomId}/join")
    public ApiResponse<CloudPublishingApplicationService.RelaySessionTokenView> joinRelaySession(
            @PathVariable("roomId") String roomId,
            @RequestBody(required = false) CloudPublishingApplicationService.JoinRelayCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.get();
        String requester = principal != null ? principal.accountId() : null;
        return ApiResponse.ok(publishingService.joinRelaySession(requester, roomId, cmd));
    }

    @PostMapping("/collab/relay/sessions/{id}/heartbeat")
    public ApiResponse<CollabRelaySession> heartbeatRelaySession(
            @PathVariable("id") String id,
            @RequestBody(required = false) RelayHeartbeatRequest req
    ) {
        return ApiResponse.ok(publishingService.heartbeatRelaySession(
                AuthContext.requireAccountId(),
                id,
                req != null ? req.activePeers() : null
        ));
    }

    @PostMapping("/collab/relay/sessions/{id}/close")
    public ApiResponse<CollabRelaySession> closeRelaySession(@PathVariable("id") String id) {
        return ApiResponse.ok(publishingService.closeRelaySession(AuthContext.requireAccountId(), id));
    }
}
