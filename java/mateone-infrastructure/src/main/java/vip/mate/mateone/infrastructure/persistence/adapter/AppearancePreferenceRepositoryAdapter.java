package vip.mate.mateone.infrastructure.persistence.adapter;

import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.appearance.AppearancePreference;
import vip.mate.mateone.domain.appearance.AppearancePreferenceRepository;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeMode;
import vip.mate.mateone.infrastructure.persistence.mapper.AppearancePreferenceMapper;
import vip.mate.mateone.infrastructure.persistence.po.AppearancePreferencePO;

import java.util.Optional;

@Repository
public class AppearancePreferenceRepositoryAdapter implements AppearancePreferenceRepository {

    private final AppearancePreferenceMapper mapper;

    public AppearancePreferenceRepositoryAdapter(AppearancePreferenceMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public AppearancePreference save(AppearancePreference pref) {
        AppearancePreferencePO po = new AppearancePreferencePO();
        po.setAccountId(pref.accountId());
        po.setLocale(pref.locale().code());
        po.setThemeMode(pref.themeMode().wireValue());
        po.setThemeId(pref.themeId());
        po.setCustomTokensJson(pref.customTokensJson());
        po.setUpdatedAt(pref.updatedAt());
        if (mapper.selectById(pref.accountId()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return pref;
    }

    @Override
    public Optional<AppearancePreference> findByAccountId(String accountId) {
        AppearancePreferencePO po = mapper.selectById(accountId);
        if (po == null) {
            return Optional.empty();
        }
        return Optional.of(new AppearancePreference(
                po.getAccountId(),
                LocaleCode.fromCode(po.getLocale()),
                ThemeMode.fromWire(po.getThemeMode()),
                po.getThemeId(),
                po.getCustomTokensJson(),
                po.getUpdatedAt()
        ));
    }
}
