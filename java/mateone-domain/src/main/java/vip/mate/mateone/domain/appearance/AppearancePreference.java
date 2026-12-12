package vip.mate.mateone.domain.appearance;

import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeMode;

public record AppearancePreference(
        String accountId,
        LocaleCode locale,
        ThemeMode themeMode,
        String themeId,
        String customTokensJson,
        long updatedAt
) {
    public static AppearancePreference defaults(String accountId, long now) {
        return new AppearancePreference(accountId, LocaleCode.EN, ThemeMode.DARK, "mateone-dark", null, now);
    }
}
