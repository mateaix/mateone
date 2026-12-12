package vip.mate.mateone.domain.appearance;

import java.util.Optional;

public interface AppearancePreferenceRepository {
    AppearancePreference save(AppearancePreference pref);
    Optional<AppearancePreference> findByAccountId(String accountId);
}
