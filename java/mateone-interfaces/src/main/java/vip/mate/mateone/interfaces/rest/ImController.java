package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.im.ImGatewayApplicationService;
import vip.mate.mateone.domain.im.ImMessage;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/im")
public class ImController {

    public record ToggleBindingRequest(Boolean enabled) {
    }

    private final ImGatewayApplicationService imService;

    public ImController(ImGatewayApplicationService imService) {
        this.imService = imService;
    }

    @GetMapping("/platforms")
    public ApiResponse<List<ImGatewayApplicationService.PlatformDescriptor>> listPlatforms() {
        return ApiResponse.ok(imService.listPlatforms());
    }

    @GetMapping("/defaults")
    public ApiResponse<ImGatewayApplicationService.ImDefaultsView> getDefaults() {
        return ApiResponse.ok(imService.getDefaults(AuthContext.requireAccountId()));
    }

    @PutMapping("/defaults")
    public ApiResponse<ImGatewayApplicationService.ImDefaultsView> updateDefaults(
            @RequestBody ImGatewayApplicationService.UpdateImDefaultsCommand cmd
    ) {
        return ApiResponse.ok(imService.updateDefaults(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/bindings")
    public ApiResponse<List<ImGatewayApplicationService.ImBindingView>> listBindings(
            @RequestParam(value = "platform", required = false) String platform
    ) {
        return ApiResponse.ok(imService.listBindings(AuthContext.requireAccountId(), platform));
    }

    @PostMapping("/bindings")
    public ApiResponse<ImGatewayApplicationService.ImBindingView> createBinding(
            @RequestBody ImGatewayApplicationService.CreateBindingCommand cmd
    ) {
        return ApiResponse.ok(imService.createBinding(AuthContext.requireAccountId(), cmd));
    }

    @PatchMapping("/bindings/{id}")
    public ApiResponse<ImGatewayApplicationService.ImBindingView> toggleBinding(
            @PathVariable("id") String id,
            @RequestBody ToggleBindingRequest req
    ) {
        boolean enabled = req != null && Boolean.TRUE.equals(req.enabled());
        return ApiResponse.ok(imService.toggleBinding(AuthContext.requireAccountId(), id, enabled));
    }

    @DeleteMapping("/bindings/{id}")
    public ApiResponse<Void> deleteBinding(@PathVariable("id") String id) {
        imService.deleteBinding(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/bindings/{id}/inbound")
    public ApiResponse<ImMessage> ingestInbound(
            @PathVariable("id") String id,
            @RequestBody ImGatewayApplicationService.InboundMessageCommand cmd
    ) {
        return ApiResponse.ok(imService.ingestInboundMessage(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/bindings/{id}/outbound")
    public ApiResponse<List<ImMessage>> sendOutbound(
            @PathVariable("id") String id,
            @RequestBody ImGatewayApplicationService.OutboundMessageCommand cmd
    ) {
        return ApiResponse.ok(imService.sendOutboundMessage(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/bindings/{id}/test")
    public ApiResponse<vip.mate.mateone.application.port.ImTransportPort.ConnectionTestResult> testBinding(
            @PathVariable("id") String id
    ) {
        return ApiResponse.ok(imService.testBindingConnection(AuthContext.requireAccountId(), id));
    }

    @GetMapping("/bindings/{id}/messages")
    public ApiResponse<List<ImMessage>> listMessages(@PathVariable("id") String id) {
        return ApiResponse.ok(imService.listMessages(AuthContext.requireAccountId(), id));
    }
}
