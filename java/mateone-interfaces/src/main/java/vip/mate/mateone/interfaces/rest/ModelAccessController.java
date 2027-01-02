package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.modelaccess.ModelAccessApplicationService;
import vip.mate.mateone.domain.modelaccess.DailyModelUsage;
import vip.mate.mateone.domain.modelaccess.ModelFavorite;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/models")
public class ModelAccessController {

    public record FavoriteRequest(String providerId, String modelId) {
    }

    public record SelectSubscriptionRequest(String providerType) {
    }

    public record ShareToggleRequest(Boolean shareEnabled) {
    }

    public record InvokeSharedRequest(String modelId, String prompt) {
    }

    private final ModelAccessApplicationService modelAccessService;

    public ModelAccessController(ModelAccessApplicationService modelAccessService) {
        this.modelAccessService = modelAccessService;
    }

    @GetMapping("/catalog")
    public ApiResponse<ModelAccessApplicationService.ModelCatalogView> catalog() {
        return ApiResponse.ok(modelAccessService.getCatalog(AuthContext.requireAccountId()));
    }

    @GetMapping("/discovery/local")
    public ApiResponse<vip.mate.mateone.application.port.LlmBridgePort.LocalDiscoveryReport> discoverLocal() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(modelAccessService.discoverLocalModels());
    }

    @GetMapping("/providers")
    public ApiResponse<List<ModelAccessApplicationService.CustomProviderView>> listProviders() {
        return ApiResponse.ok(modelAccessService.listProviders(AuthContext.requireAccountId()));
    }

    @PostMapping("/providers")
    public ApiResponse<ModelAccessApplicationService.CustomProviderView> createProvider(
            @RequestBody ModelAccessApplicationService.UpsertProviderCommand cmd
    ) {
        return ApiResponse.ok(modelAccessService.createProvider(AuthContext.requireAccountId(), cmd));
    }

    @PostMapping("/providers/probe")
    public ApiResponse<vip.mate.mateone.application.port.LlmBridgePort.ProbeProviderResult> probeProvider(
            @RequestBody ModelAccessApplicationService.ProbeProviderCommand cmd
    ) {
        return ApiResponse.ok(modelAccessService.probeProvider(AuthContext.requireAccountId(), cmd));
    }

    @PutMapping({"/providers/{id}", "/custom-providers/{id}"})
    public ApiResponse<ModelAccessApplicationService.CustomProviderView> updateProvider(
            @PathVariable("id") String id,
            @RequestBody ModelAccessApplicationService.UpsertProviderCommand cmd
    ) {
        return ApiResponse.ok(modelAccessService.updateProvider(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/providers/{id}")
    public ApiResponse<Void> deleteProvider(@PathVariable("id") String id) {
        modelAccessService.deleteProvider(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PutMapping("/providers/{id}/share")
    public ApiResponse<ModelAccessApplicationService.CustomProviderView> toggleShare(
            @PathVariable("id") String id,
            @RequestBody ShareToggleRequest req
    ) {
        return ApiResponse.ok(modelAccessService.toggleProviderShare(
                AuthContext.requireAccountId(),
                id,
                req != null && Boolean.TRUE.equals(req.shareEnabled())
        ));
    }

    @PostMapping("/providers/{id}/invoke")
    public ApiResponse<ModelAccessApplicationService.SharedInvokeResult> invokeProvider(
            @PathVariable("id") String id,
            @RequestBody InvokeSharedRequest req
    ) {
        return ApiResponse.ok(modelAccessService.invokeSharedProvider(
                AuthContext.requireAccountId(),
                id,
                req != null ? req.modelId() : null,
                req != null ? req.prompt() : null
        ));
    }

    @GetMapping("/favorites")
    public ApiResponse<List<ModelFavorite>> listFavorites() {
        return ApiResponse.ok(modelAccessService.listFavorites(AuthContext.requireAccountId()));
    }

    @PostMapping("/favorites")
    public ApiResponse<ModelFavorite> addFavorite(@RequestBody FavoriteRequest req) {
        return ApiResponse.ok(modelAccessService.addFavorite(
                AuthContext.requireAccountId(), req.providerId(), req.modelId()
        ));
    }

    @DeleteMapping("/favorites")
    public ApiResponse<Void> removeFavorite(
            @RequestParam("providerId") String providerId,
            @RequestParam("modelId") String modelId
    ) {
        modelAccessService.removeFavorite(AuthContext.requireAccountId(), providerId, modelId);
        return ApiResponse.ok(null);
    }

    @GetMapping("/subscriptions")
    public ApiResponse<List<ModelAccessApplicationService.SubscriptionView>> listSubscriptions() {
        return ApiResponse.ok(modelAccessService.listSubscriptions(AuthContext.requireAccountId()));
    }

    @PostMapping("/subscriptions")
    public ApiResponse<ModelAccessApplicationService.SubscriptionView> createSubscription(
            @RequestBody ModelAccessApplicationService.UpsertSubscriptionCommand cmd
    ) {
        return ApiResponse.ok(modelAccessService.createSubscription(AuthContext.requireAccountId(), cmd));
    }

    @PutMapping("/subscriptions/{id}")
    public ApiResponse<ModelAccessApplicationService.SubscriptionView> updateSubscription(
            @PathVariable("id") String id,
            @RequestBody ModelAccessApplicationService.UpsertSubscriptionCommand cmd
    ) {
        return ApiResponse.ok(modelAccessService.updateSubscription(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/subscriptions/{id}")
    public ApiResponse<Void> deleteSubscription(@PathVariable("id") String id) {
        modelAccessService.deleteSubscription(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/subscriptions/select")
    public ApiResponse<ModelAccessApplicationService.SubscriptionView> selectSubscription(
            @RequestBody SelectSubscriptionRequest req
    ) {
        return ApiResponse.ok(modelAccessService.selectSubscription(
                AuthContext.requireAccountId(), req.providerType()
        ));
    }

    @GetMapping("/usage/daily")
    public ApiResponse<List<DailyModelUsage>> dailyUsage() {
        return ApiResponse.ok(modelAccessService.getDailyUsage(AuthContext.requireAccountId()));
    }

    @GetMapping("/usage/summary")
    public ApiResponse<ModelAccessApplicationService.UsageSummaryView> usageSummary() {
        return ApiResponse.ok(modelAccessService.getUsageSummary(AuthContext.requireAccountId()));
    }

    @PostMapping("/usage/record")
    public ApiResponse<DailyModelUsage> recordUsage(
            @RequestBody ModelAccessApplicationService.RecordUsageCommand cmd
    ) {
        return ApiResponse.ok(modelAccessService.recordUsage(AuthContext.requireAccountId(), cmd));
    }
}
