package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.marketplace.MarketplaceApplicationService;
import vip.mate.mateone.application.port.OpenSourceCatalogPort;
import vip.mate.mateone.domain.marketplace.GhostCard;
import vip.mate.mateone.domain.marketplace.McpAppViewState;
import vip.mate.mateone.domain.marketplace.PluginRecord;
import vip.mate.mateone.domain.marketplace.SkillRecord;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
public class MarketplaceController {

    public record ToggleEnabledRequest(Boolean enabled) {
    }

    private final MarketplaceApplicationService marketplaceService;

    public MarketplaceController(MarketplaceApplicationService marketplaceService) {
        this.marketplaceService = marketplaceService;
    }

    @GetMapping("/api/v1/marketplace/catalog")
    public ApiResponse<OpenSourceCatalogPort.OpenSourceCatalogView> getOpenSourceCatalog() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.getOpenSourceCatalog());
    }

    @GetMapping("/api/v1/skills")
    public ApiResponse<List<SkillRecord>> listSkills(
            @RequestParam(value = "q", required = false) String query
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.listSkills(query));
    }

    @PostMapping("/api/v1/skills")
    public ApiResponse<SkillRecord> publishSkill(
            @RequestBody MarketplaceApplicationService.PublishSkillCommand cmd
    ) {
        String accountId = AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.publishSkill(accountId, cmd));
    }

    @GetMapping("/api/v1/skills/{slug}")
    public ApiResponse<SkillRecord> getSkill(@PathVariable("slug") String slug) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.getSkillBySlug(slug));
    }

    @PostMapping("/api/v1/skills/{id}/install")
    public ApiResponse<SkillRecord> installSkill(@PathVariable("id") String id) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.installSkill(id));
    }

    @DeleteMapping("/api/v1/skills/{id}")
    public ApiResponse<Void> deleteSkill(@PathVariable("id") String id) {
        AuthContext.Principal p = AuthContext.require();
        marketplaceService.deleteSkill(p.accountId(), p.role(), p.localSkip(), id);
        return ApiResponse.ok(null);
    }

    @GetMapping("/api/v1/plugins")
    public ApiResponse<List<PluginRecord>> listPlugins() {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.listPlugins());
    }

    @PostMapping("/api/v1/plugins")
    public ApiResponse<PluginRecord> installPlugin(
            @RequestBody MarketplaceApplicationService.InstallPluginCommand cmd
    ) {
        return ApiResponse.ok(marketplaceService.installPlugin(AuthContext.requireAccountId(), cmd));
    }

    @PatchMapping("/api/v1/plugins/{id}")
    public ApiResponse<PluginRecord> togglePlugin(
            @PathVariable("id") String id,
            @RequestBody ToggleEnabledRequest req
    ) {
        AuthContext.Principal p = AuthContext.require();
        boolean enabled = req != null && Boolean.TRUE.equals(req.enabled());
        return ApiResponse.ok(marketplaceService.togglePlugin(p.accountId(), p.role(), p.localSkip(), id, enabled));
    }

    @DeleteMapping("/api/v1/plugins/{id}")
    public ApiResponse<Void> uninstallPlugin(@PathVariable("id") String id) {
        AuthContext.Principal p = AuthContext.require();
        marketplaceService.uninstallPlugin(p.accountId(), p.role(), p.localSkip(), id);
        return ApiResponse.ok(null);
    }

    @GetMapping("/api/v1/mcp/servers")
    public ApiResponse<List<MarketplaceApplicationService.McpServerView>> listMcpServers() {
        return ApiResponse.ok(marketplaceService.listMcpServers(AuthContext.requireAccountId()));
    }

    @PostMapping("/api/v1/mcp/servers")
    public ApiResponse<MarketplaceApplicationService.McpServerView> registerMcpServer(
            @RequestBody MarketplaceApplicationService.CreateMcpServerCommand cmd
    ) {
        return ApiResponse.ok(marketplaceService.registerMcpServer(AuthContext.requireAccountId(), cmd));
    }

    @PatchMapping("/api/v1/mcp/servers/{id}")
    public ApiResponse<MarketplaceApplicationService.McpServerView> toggleMcpServer(
            @PathVariable("id") String id,
            @RequestBody ToggleEnabledRequest req
    ) {
        boolean enabled = req != null && Boolean.TRUE.equals(req.enabled());
        return ApiResponse.ok(marketplaceService.toggleMcpServer(AuthContext.requireAccountId(), id, enabled));
    }

    @PutMapping("/api/v1/mcp/servers/{id}")
    public ApiResponse<MarketplaceApplicationService.McpServerView> updateMcpServer(
            @PathVariable("id") String id,
            @RequestBody MarketplaceApplicationService.UpdateMcpServerCommand cmd
    ) {
        return ApiResponse.ok(marketplaceService.updateMcpServer(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/api/v1/mcp/servers/{id}")
    public ApiResponse<Void> deleteMcpServer(@PathVariable("id") String id) {
        marketplaceService.deleteMcpServer(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @GetMapping("/api/v1/ghost-cards")
    public ApiResponse<List<GhostCard>> listGhostCards(
            @RequestParam("sessionId") String sessionId
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.listGhostCards(sessionId));
    }

    @PostMapping("/api/v1/ghost-cards")
    public ApiResponse<GhostCard> createGhostCard(
            @RequestBody MarketplaceApplicationService.CreateGhostCardCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.createGhostCard(cmd));
    }

    @PostMapping("/api/v1/ghost-cards/{id}/action")
    public ApiResponse<GhostCard> dispatchGhostCardAction(
            @PathVariable("id") String id,
            @RequestBody MarketplaceApplicationService.GhostCardActionCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.dispatchGhostCardAction(id, cmd));
    }

    @GetMapping("/api/v1/mcp/view-states")
    public ApiResponse<List<McpAppViewState>> listMcpViewStates(
            @RequestParam("sessionId") String sessionId
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.listMcpViewStates(sessionId));
    }

    @PutMapping("/api/v1/mcp/view-states")
    public ApiResponse<McpAppViewState> upsertMcpViewState(
            @RequestBody MarketplaceApplicationService.UpsertMcpViewStateCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(marketplaceService.upsertMcpViewState(cmd));
    }
}
