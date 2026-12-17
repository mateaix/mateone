package vip.mate.mateone.domain.shared;

public final class LocaleHolder {

    private static final ThreadLocal<LocaleCode> CURRENT = new ThreadLocal<>();

    private LocaleHolder() {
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
