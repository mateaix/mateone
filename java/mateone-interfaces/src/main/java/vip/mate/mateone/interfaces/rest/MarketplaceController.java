package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.marketplace.MarketplaceApplicationService;
import vip.mate.mateone.domain.marketplace.SkillRecord;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
public class MarketplaceController {

    private final MarketplaceApplicationService marketplaceService;

    public MarketplaceController(MarketplaceApplicationService marketplaceService) {
        this.marketplaceService = marketplaceService;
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
        AuthContext.requireAccountId();
        marketplaceService.deleteSkill(id);
        return ApiResponse.ok(null);
    }
}
