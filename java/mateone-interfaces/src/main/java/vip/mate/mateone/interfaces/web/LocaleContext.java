package vip.mate.mateone.interfaces.web;

import vip.mate.mateone.domain.shared.LocaleCode;

public final class LocaleContext {

    private static final ThreadLocal<LocaleCode> CURRENT = new ThreadLocal<>();

    private LocaleContext() {
    }

    public static void set(LocaleCode locale) {
        CURRENT.set(locale == null ? LocaleCode.EN : locale);
    }

    public static LocaleCode get() {
        LocaleCode loc = CURRENT.get();
        return loc != null ? loc : LocaleCode.EN;
    }

    public static void clear() {
        CURRENT.remove();
    }
}
