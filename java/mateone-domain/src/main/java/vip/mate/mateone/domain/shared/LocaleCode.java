package vip.mate.mateone.domain.shared;

import java.util.Arrays;

public enum LocaleCode {
    EN("en", "English", true),
    ZH_CN("zh-CN", "简体中文", false),
    JA("ja", "日本語", false),
    ES("es", "Español", false),
    KO("ko", "한국어", false);

    private final String code;
    private final String displayName;
    private final boolean primary;

    LocaleCode(String code, String displayName, boolean primary) {
        this.code = code;
        this.displayName = displayName;
        this.primary = primary;
    }

    public String code() {
        return code;
    }

    public String displayName() {
        return displayName;
    }

    public boolean isPrimary() {
        return primary;
    }

    public static LocaleCode fromCode(String raw) {
        if (raw == null || raw.isBlank()) {
            return EN;
        }
        String norm = raw.trim().toLowerCase();
        if (norm.startsWith("zh")) return ZH_CN;
        if (norm.startsWith("ja")) return JA;
        if (norm.startsWith("es")) return ES;
        if (norm.startsWith("ko")) return KO;
        return EN;
    }

    public static LocaleCode fromAcceptLanguage(String header) {
        if (header == null || header.isBlank()) {
            return EN;
        }
        LocaleCode best = null;
        double bestQ = -1.0;
        for (String part : header.split(",")) {
            String[] segments = part.trim().split(";");
            if (segments.length == 0) continue;
            String tag = segments[0].trim().toLowerCase();
            if (tag.isEmpty() || tag.equals("*")) continue;
            double q = 1.0;
            for (int i = 1; i < segments.length; i++) {
                String p = segments[i].trim();
                if (p.startsWith("q=")) {
                    try {
                        q = Double.parseDouble(p.substring(2));
                    } catch (NumberFormatException ignored) {
                    }
                }
            }
            LocaleCode candidate = null;
            if (tag.startsWith("en")) candidate = EN;
            else if (tag.startsWith("zh")) candidate = ZH_CN;
            else if (tag.startsWith("ja")) candidate = JA;
            else if (tag.startsWith("es")) candidate = ES;
            else if (tag.startsWith("ko")) candidate = KO;

            if (candidate != null && q > bestQ) {
                bestQ = q;
                best = candidate;
            }
        }
        return best != null ? best : EN;
    }

    public static LocaleCode[] supported() {
        return Arrays.copyOf(values(), values().length);
    }
}
