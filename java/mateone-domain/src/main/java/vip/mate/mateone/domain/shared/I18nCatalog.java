package vip.mate.mateone.domain.shared;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Properties;
import java.util.Set;

public final class I18nCatalog {

    private static final String BUNDLE_PREFIX = "/i18n/messages_";
    private static final String BUNDLE_SUFFIX = ".properties";

    private static final Map<LocaleCode, Map<String, String>> BUNDLES = new EnumMap<>(LocaleCode.class);
    private static final Set<String> ORDERED_KEYS;

    static {
        Set<String> keys = new LinkedHashSet<>();
        for (LocaleCode loc : LocaleCode.supported()) {
            Map<String, String> loaded = loadPropertiesBundle(loc);
            BUNDLES.put(loc, loaded);
            if (loc == LocaleCode.EN) {
                keys.addAll(loaded.keySet());
            }
        }
        for (Map<String, String> bundle : BUNDLES.values()) {
            keys.addAll(bundle.keySet());
        }
        ORDERED_KEYS = Collections.unmodifiableSet(keys);
    }

    private I18nCatalog() {
    }

    private static Map<String, String> loadPropertiesBundle(LocaleCode locale) {
        String resourcePath = BUNDLE_PREFIX + locale.code() + BUNDLE_SUFFIX;
        try (InputStream in = I18nCatalog.class.getResourceAsStream(resourcePath)) {
            if (in == null) {
                throw new IllegalStateException("Missing i18n resource bundle on classpath: " + resourcePath);
            }
            Properties props = new Properties();
            props.load(new InputStreamReader(in, StandardCharsets.UTF_8));
            Map<String, String> out = new LinkedHashMap<>();
            for (String name : props.stringPropertyNames()) {
                out.put(name, props.getProperty(name));
            }
            return Collections.unmodifiableMap(out);
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to load i18n resource bundle: " + resourcePath, ex);
        }
    }

    public static String translate(LocaleCode locale, String key, Map<String, String> params) {
        LocaleCode resolved = locale == null ? LocaleCode.EN : locale;
        String template = key;
        Map<String, String> localeBundle = BUNDLES.get(resolved);
        String candidate = localeBundle == null ? null : localeBundle.get(key);
        if (candidate == null || candidate.isBlank()) {
            Map<String, String> fallback = BUNDLES.get(LocaleCode.EN);
            candidate = fallback == null ? null : fallback.get(key);
        }
        if (candidate != null) {
            template = candidate;
        }
        if (params != null && !params.isEmpty()) {
            for (Map.Entry<String, String> e : params.entrySet()) {
                template = template.replace("{" + e.getKey() + "}", e.getValue() == null ? "" : e.getValue());
            }
        }
        return template;
    }

    public static String translate(LocaleCode locale, String key) {
        return translate(locale, key, Map.of());
    }

    public static Map<String, String> bundle(LocaleCode locale) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String key : ORDERED_KEYS) {
            out.put(key, translate(locale, key));
        }
        return Collections.unmodifiableMap(out);
    }
}
