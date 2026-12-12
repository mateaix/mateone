package vip.mate.mateone.domain.identity;

import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeMode;

public record Account(
        String id,
        String username,
        String email,
        String passwordHash,
        String displayName,
        String region,
        LocaleCode locale,
        ThemeMode themeMode,
        String themeId,
        boolean skipLoginLocal,
        String status,
        String role,
        long createdAt,
        long updatedAt
) {
}
