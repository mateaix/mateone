package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.im.OfficialImRoutingApplicationService;
import vip.mate.mateone.domain.im.ImChatPolicy;
import vip.mate.mateone.domain.im.ImCloudDispatch;
import vip.mate.mateone.domain.im.ImUserIdentityLink;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/im")
public class OfficialImRoutingController {

    private final OfficialImRoutingApplicationService routingService;
    private final ObjectMapper objectMapper;

    public OfficialImRoutingController(
            OfficialImRoutingApplicationService routingService,
            ObjectMapper objectMapper
    ) {
        this.routingService = routingService;
        this.objectMapper = objectMapper;
    }

    @PostMapping("/identity-links")
    public ApiResponse<ImUserIdentityLink> linkIdentity(
            @RequestBody OfficialImRoutingApplicationService.LinkIdentityCommand cmd
    ) {
        return ApiResponse.ok(routingService.linkIdentity(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/identity-links")
    public ApiResponse<List<ImUserIdentityLink>> listIdentityLinks() {
        return ApiResponse.ok(routingService.listIdentityLinks(AuthContext.requireAccountId()));
    }

    @DeleteMapping("/identity-links/{id}")
    public ApiResponse<Void> unlinkIdentity(@PathVariable("id") String id) {
        routingService.unlinkIdentity(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PutMapping("/chat-policies")
    public ApiResponse<ImChatPolicy> upsertChatPolicy(
            @RequestHeader(value = "X-Tenant-Id", required = false) String headerTenantId,
            @RequestBody OfficialImRoutingApplicationService.UpsertChatPolicyCommand cmd
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(routingService.upsertChatPolicy(
                principal.accountId(),
                principal.effectiveTenantId(headerTenantId),
                cmd
        ));
    }

    @GetMapping("/chat-policies")
    public ApiResponse<List<ImChatPolicy>> listChatPolicies() {
        return ApiResponse.ok(routingService.listChatPolicies(AuthContext.requireAccountId()));
    }

    @DeleteMapping("/chat-policies/{id}")
    public ApiResponse<Void> deleteChatPolicy(@PathVariable("id") String id) {
        routingService.deleteChatPolicy(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @GetMapping("/dispatches")
    public ApiResponse<List<ImCloudDispatch>> listDispatches(
            @RequestParam(value = "limit", defaultValue = "50") int limit
    ) {
        return ApiResponse.ok(routingService.listDispatches(AuthContext.requireAccountId(), limit));
    }

    @PostMapping("/official/webhooks/{platform}")
    public ApiResponse<OfficialImRoutingApplicationService.WebhookDispatchResult> officialWebhook(
            @PathVariable("platform") String platform,
            @RequestHeader(value = "X-Im-Signature", required = false) String signature,
            @RequestBody String rawBody
    ) {
        var cmd = parseWebhookCommand(rawBody, "message");
        return ApiResponse.ok(routingService.handleOfficialWebhook(platform, rawBody, signature, cmd));
    }

    @PostMapping("/official/webhooks/{platform}/card-action")
    public ApiResponse<OfficialImRoutingApplicationService.WebhookDispatchResult> officialCardAction(
            @PathVariable("platform") String platform,
            @RequestHeader(value = "X-Im-Signature", required = false) String signature,
            @RequestBody String rawBody
    ) {
        var cmd = parseWebhookCommand(rawBody, "card_action");
        return ApiResponse.ok(routingService.handleOfficialWebhook(platform, rawBody, signature, cmd));
    }

    private OfficialImRoutingApplicationService.OfficialWebhookCommand parseWebhookCommand(
            String rawBody,
            String defaultDispatchType
    ) {
        try {
            JsonNode node = objectMapper.readTree(rawBody == null || rawBody.isBlank() ? "{}" : rawBody);
            return new OfficialImRoutingApplicationService.OfficialWebhookCommand(
                    textOrNull(node, "externalChatId"),
                    textOrNull(node, "externalMessageId"),
                    textOrNull(node, "externalSenderId"),
                    textOrNull(node, "promptText"),
                    textOrNull(node, "actionId"),
                    textOrNull(node, "actionPayloadJson"),
                    boolOrNull(node, "mentioned"),
                    boolOrNull(node, "legacyMember"),
                    defaultDispatchType
            );
        } catch (Exception ex) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.webhook_json_invalid",
                    "Invalid JSON payload for official IM webhook"
            );
        }
    }

    private static String textOrNull(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull()) {
            return null;
        }
        String val = node.get(field).asText();
        return (val == null || val.isBlank()) ? null : val;
    }

    private static Boolean boolOrNull(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull()) {
            return null;
        }
        return node.get(field).asBoolean();
    }
}
