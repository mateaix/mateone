package vip.mate.mateone.interfaces.rest;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.appearance.AppearanceApplicationService;
import vip.mate.mateone.domain.shared.ThemeCatalog;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/appearance")
public class AppearanceController {

    public record UpdatePreferencesRequest(
            String locale,
            String themeMode,
            String themeId,
            String customTokensJson,
            String systemAppearance
    ) {
    }

    private final AppearanceApplicationService appearanceService;

    public AppearanceController(AppearanceApplicationService appearanceService) {
        this.appearanceService = appearanceService;
    }

    @GetMapping("/themes")
    public ApiResponse<List<ThemeCatalog.ThemeDefinition>> listThemes() {
        return ApiResponse.ok(appearanceService.listThemes());
    }

    @GetMapping(value = "/themes/{id}/css", produces = "text/css")
    public String getThemeCss(
            @PathVariable String id,
            @RequestParam(defaultValue = "dark") String mode,
            @RequestParam(defaultValue = "dark") String systemAppearance
    ) {
        return appearanceService.getThemeCss(id, mode, systemAppearance);
    }

    @GetMapping("/preferences")
    public ApiResponse<AppearanceApplicationService.AppearanceResponse> getPreferences(
            @RequestParam(defaultValue = "dark") String systemAppearance
    ) {
        return ApiResponse.ok(appearanceService.getPreferences(
                AuthContext.requireAccountId(),
                systemAppearance
        ));
    }

    @PutMapping(value = "/preferences", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ApiResponse<AppearanceApplicationService.AppearanceResponse> updatePreferences(
            @RequestBody UpdatePreferencesRequest req
    ) {
        return ApiResponse.ok(appearanceService.updatePreferences(
                AuthContext.requireAccountId(),
                new AppearanceApplicationService.UpdateAppearanceCommand(
                        req.locale(),
                        req.themeMode(),
                        req.themeId(),
                        req.customTokensJson(),
                        req.systemAppearance()
                )
        ));
    }
}
