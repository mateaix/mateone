package vip.mate.mateone.interfaces.web;

import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.LocaleHolder;

public final class LocaleContext {

    private LocaleContext() {
    }

    public static void set(LocaleCode locale) {
        LocaleHolder.set(locale);
    }

    public static LocaleCode get() {
        return LocaleHolder.get();
    }

    public static void clear() {
        LocaleHolder.clear();
    }
}
