package vip.mate.mateone.interfaces.web;

import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Configuration
public class CorsConfig {

    private static final List<String> TAURI_DESKTOP_ORIGINS = List.of(
            "tauri://localhost",
            "http://tauri.localhost",
            "https://tauri.localhost"
    );

    public static List<String> buildEffectiveOriginPatterns(String rawPatterns) {
        List<String> parsed = Arrays.stream((rawPatterns == null ? "*" : rawPatterns).split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
        if (parsed.isEmpty() || parsed.contains("*")) {
            return List.of("*");
        }
        Set<String> merged = new LinkedHashSet<>(parsed);
        merged.addAll(TAURI_DESKTOP_ORIGINS);
        return new ArrayList<>(merged);
    }

    @Bean
    public FilterRegistrationBean<CorsFilter> corsFilterRegistration(MateOneProperties properties) {
        CorsConfiguration cfg = new CorsConfiguration();
        String rawPatterns = properties.getCors() != null
                ? properties.getCors().getAllowedOriginPatterns()
                : "*";
        cfg.setAllowedOriginPatterns(buildEffectiveOriginPatterns(rawPatterns));
        cfg.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        cfg.setAllowedHeaders(List.of("*"));
        cfg.setExposedHeaders(List.of("traceparent", "X-RateLimit-Remaining", "Content-Disposition"));
        cfg.setAllowCredentials(true);
        cfg.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", cfg);

        FilterRegistrationBean<CorsFilter> registration = new FilterRegistrationBean<>(new CorsFilter(source));
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return registration;
    }
}
