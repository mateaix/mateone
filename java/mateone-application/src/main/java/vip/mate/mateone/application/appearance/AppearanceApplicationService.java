package vip.mate.mateone.application.appearance;

import vip.mate.mateone.domain.appearance.AppearancePreference;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeCatalog;
import vip.mate.mateone.domain.shared.ThemeMode;

import java.time.Instant;
import java.util.List;

public class AppearanceApplicationService {

    public record UpdateAppearanceCommand(
            String locale,
            String themeMode,
            String themeId,
            String customTokensJson,
            String systemAppearance
    ) {
    }

    public record AppearanceResponse(
            String accountId,
            String locale,
            String themeMode,
            String themeId,
            String customTokensJson,
            ThemeCatalog.ResolvedTheme resolvedTheme,
            long updatedAt
    ) {
    }

    private final AppearancePreferenceRepository repository;

    public AppearanceApplicationService(AppearancePreferenceRepository repository) {
        this.repository = repository;
    }

    public List<ThemeCatalog.ThemeDefinition> listThemes() {
        return ThemeCatalog.builtinThemes();
    }

    public String getThemeCss(String themeId, String mode, String systemAppearance) {
        var resolved = ThemeCatalog.resolve(themeId, ThemeMode.fromWire(mode), systemAppearance);
        return ThemeCatalog.toCssVariables(resolved);
    }

    public AppearanceResponse getPreferences(String accountId, String systemAppearance) {
        long now = Instant.now().toEpochMilli();
        AppearancePreference pref = repository.findByAccountId(accountId)
                .orElseGet(() -> AppearancePreference.defaults(accountId, now));
        var resolved = ThemeCatalog.resolve(pref.themeId(), pref.themeMode(), systemAppearance);
        return new AppearanceResponse(
                pref.accountId(),
                pref.locale().code(),
                pref.themeMode().wireValue(),
                pref.themeId(),
                pref.customTokensJson(),
                resolved,
                pref.updatedAt()
        );
    }

    public AppearanceResponse updatePreferences(String accountId, UpdateAppearanceCommand cmd) {
        long now = Instant.now().toEpochMilli();
        AppearancePreference current = repository.findByAccountId(accountId)
                .orElseGet(() -> AppearancePreference.defaults(accountId, now));

        LocaleCode locale = (cmd.locale() != null && !cmd.locale().isBlank())
                ? LocaleCode.fromCode(cmd.locale()) : current.locale();
        ThemeMode mode = (cmd.themeMode() != null && !cmd.themeMode().isBlank())
                ? ThemeMode.fromWire(cmd.themeMode()) : current.themeMode();
        String themeId = (cmd.themeId() != null && !cmd.themeId().isBlank())
                ? cmd.themeId().trim() : current.themeId();
        String customTokens = cmd.customTokensJson() != null ? cmd.customTokensJson() : current.customTokensJson();

        AppearancePreference updated = new AppearancePreference(accountId, locale, mode, themeId, customTokens, now);
        repository.save(updated);

        var resolved = ThemeCatalog.resolve(updated.themeId(), updated.themeMode(), cmd.systemAppearance());
        return new AppearanceResponse(
                updated.accountId(),
                updated.locale().code(),
                updated.themeMode().wireValue(),
                updated.themeId(),
                updated.customTokensJson(),
                resolved,
                updated.updatedAt()
        );
    }
}
