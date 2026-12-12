package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.appearance.PreferencesApplicationService;
import vip.mate.mateone.domain.shared.ContextWindowBudget;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/preferences")
public class PreferencesController {

    public record EvaluateBudgetRequest(String sessionId, Long usedTokens, Long limitTokens) {
    }

    private final PreferencesApplicationService preferencesService;

    public PreferencesController(PreferencesApplicationService preferencesService) {
        this.preferencesService = preferencesService;
    }

    @GetMapping
    public ApiResponse<PreferencesApplicationService.WorkspacePreferencesView> getPreferences() {
        return ApiResponse.ok(preferencesService.getWorkspacePreferences(AuthContext.requireAccountId()));
    }

    @PutMapping
    public ApiResponse<PreferencesApplicationService.WorkspacePreferencesView> updatePreferences(
            @RequestBody PreferencesApplicationService.UpdatePreferencesCommand cmd
    ) {
        return ApiResponse.ok(preferencesService.updateWorkspacePreferences(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/regions")
    public ApiResponse<List<ContextWindowBudget.RegionEndpoint>> listRegions() {
        return ApiResponse.ok(preferencesService.listRegions());
    }

    @PostMapping("/context-budget")
    public ApiResponse<PreferencesApplicationService.ContextBudgetEvaluation> evaluateBudget(
            @RequestBody EvaluateBudgetRequest req
    ) {
        long used = req != null && req.usedTokens() != null ? req.usedTokens() : 0L;
        long limit = req != null && req.limitTokens() != null ? req.limitTokens() : 200_000L;
        return ApiResponse.ok(preferencesService.evaluateContextBudget(
                AuthContext.requireAccountId(),
                req != null ? req.sessionId() : null,
                used,
                limit
        ));
    }
}
