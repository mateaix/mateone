package vip.mate.mateone.interfaces.rest;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.modelaccess.CloudModelGatewayApplicationService;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

@RestController
@RequestMapping("/api/v1/client")
public class ClientBootstrapController {

    private final CloudModelGatewayApplicationService gatewayService;

    public ClientBootstrapController(CloudModelGatewayApplicationService gatewayService) {
        this.gatewayService = gatewayService;
    }

    @GetMapping("/bootstrap")
    public ResponseEntity<ApiResponse<CloudModelGatewayApplicationService.ClientBootstrapBundle>> bootstrap(
            @RequestHeader(value = "X-Tenant-Id", required = false) String tenantHeader,
            @RequestHeader(value = "X-Client-Version", required = false) String clientVersionHeader,
            @RequestHeader(value = "X-Client-Region", required = false) String clientRegionHeader,
            @RequestParam(value = "clientVersion", required = false) String clientVersionParam,
            @RequestParam(value = "region", required = false) String clientRegionParam,
            @RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String ifNoneMatch,
            HttpServletRequest request
    ) {
        AuthContext.Principal principal = AuthContext.require();
        String tenantId = principal.effectiveTenantId(tenantHeader);
        String clientVersion = firstNonBlank(clientVersionHeader, clientVersionParam);
        String clientRegion = firstNonBlank(clientRegionHeader, clientRegionParam);
        String gatewayBaseUrl = buildGatewayBaseUrl(request);
        var bundle = gatewayService.buildClientBootstrap(
                principal.accountId(), tenantId, gatewayBaseUrl, clientVersion, clientRegion
        );

        if (ifNoneMatch != null && ifNoneMatch.trim().equals(bundle.etag())) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED)
                    .eTag(bundle.etag())
                    .build();
        }
        return ResponseEntity.ok()
                .eTag(bundle.etag())
                .body(ApiResponse.ok(bundle));
    }

    private static String firstNonBlank(String a, String b) {
        if (a != null && !a.isBlank()) return a.trim();
        if (b != null && !b.isBlank()) return b.trim();
        return null;
    }

    private static String buildGatewayBaseUrl(HttpServletRequest request) {
        String scheme = request.getScheme();
        String host = request.getServerName();
        int port = request.getServerPort();
        boolean defaultPort = ("http".equalsIgnoreCase(scheme) && port == 80)
                || ("https".equalsIgnoreCase(scheme) && port == 443);
        return scheme + "://" + host + (defaultPort ? "" : ":" + port) + "/v1";
    }
}
