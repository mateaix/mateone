package vip.mate.mateone.domain.shared;

import java.util.List;

public final class ThemeCatalog {

    public record DesignTokens(
            String bgCanvas,
            String bgSurface,
            String bgElevated,
            String bgSidebar,
            String fgPrimary,
            String fgSecondary,
            String fgMuted,
            String borderDefault,
            String borderFocus,
            String accentPrimary,
            String accentHover,
            String statusSuccess,
            String statusWarning,
            String statusError,
            String statusInfo,
            String diffAddedBg,
            String diffRemovedBg,
            String codeBg,
            String fontSans,
            String fontMono,
            String radiusSm,
            String radiusMd,
            String radiusLg
    ) {
    }

    public record ThemeDefinition(
            String id,
            String name,
            String appearance,
            boolean builtin,
            DesignTokens tokens
    ) {
    }

    public record ResolvedTheme(
            String id,
            String name,
            ThemeMode requestedMode,
            String appearance,
            DesignTokens tokens
    ) {
    }

    private static final String SANS_FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    private static final String MONO_FONT = "'JetBrains Mono', 'SF Mono', Menlo, monospace";

    private static final List<ThemeDefinition> BUILTINS = List.of(
            new ThemeDefinition("mateone-dark", "MateOne Dark", "dark", true,
                    darkTokens("#0d1117", "#161b22", "#1f2630", "#090d13")),
            new ThemeDefinition("mateone-midnight-oled", "MateOne Midnight OLED", "dark", true,
                    darkTokens("#000000", "#0a0d12", "#131820", "#030508")),
            new ThemeDefinition("mateone-high-contrast-dark", "MateOne High Contrast Dark", "dark", true,
                    new DesignTokens(
                            "#05070a", "#0f141c", "#1b222e", "#000000",
                            "#ffffff", "#e2e8f0", "#a0aec0",
                            "#4a5568", "#63b3ed", "#38bdf8", "#7dd3fc",
                            "#34d399", "#fbbf24", "#f87171", "#60a5fa",
                            "rgba(52, 211, 153, 0.22)", "rgba(248, 113, 113, 0.22)", "#090d14",
                            SANS_FONT, MONO_FONT, "6px", "10px", "14px"
                    )),
            new ThemeDefinition("mateone-light", "MateOne Light", "light", true,
                    new DesignTokens(
                            "#ffffff", "#f6f8fa", "#ffffff", "#f0f3f6",
                            "#1f2328", "#424a53", "#6e7781",
                            "#d0d7de", "#0969da", "#2563eb", "#1d4ed8",
                            "#1a7f37", "#9a6700", "#cf222e", "#0969da",
                            "rgba(26, 127, 55, 0.12)", "rgba(207, 34, 46, 0.12)", "#f6f8fa",
                            SANS_FONT, MONO_FONT, "6px", "10px", "14px"
                    ))
    );

    private ThemeCatalog() {
    }

    private static DesignTokens darkTokens(String canvas, String surface, String elevated, String sidebar) {
        return new DesignTokens(
                canvas, surface, elevated, sidebar,
                "#f0f6fc", "#b1bac4", "#7d8590",
                "#30363d", "#58a6ff", "#3b82f6", "#60a5fa",
                "#2ea043", "#d29922", "#f85149", "#58a6ff",
                "rgba(46, 160, 67, 0.18)", "rgba(248, 81, 73, 0.18)", "#0b0f16",
                SANS_FONT, MONO_FONT, "6px", "10px", "14px"
        );
    }

    public static List<ThemeDefinition> builtinThemes() {
        return BUILTINS;
    }

    public static ResolvedTheme resolve(String themeId, ThemeMode mode, String systemAppearance) {
        ThemeMode effectiveMode = mode == null ? ThemeMode.DARK : mode;
        String targetAppearance = switch (effectiveMode) {
            case LIGHT -> "light";
            case DARK -> "dark";
            case SYSTEM -> "light".equalsIgnoreCase(systemAppearance) ? "light" : "dark";
        };
        ThemeDefinition chosen = BUILTINS.stream()
                .filter(t -> t.id().equals(themeId) && t.appearance().equals(targetAppearance))
                .findFirst()
                .orElseGet(() -> BUILTINS.stream()
                        .filter(t -> t.appearance().equals(targetAppearance))
                        .findFirst()
                        .orElse(BUILTINS.getFirst()));

        return new ResolvedTheme(chosen.id(), chosen.name(), effectiveMode, chosen.appearance(), chosen.tokens());
    }

    public static String toCssVariables(ResolvedTheme theme) {
        DesignTokens t = theme.tokens();
        String scheme = theme.appearance();
        return """
                :root[data-theme="%s"], :root {
                  color-scheme: %s;
                  --mo-bg-canvas: %s;
                  --mo-bg-surface: %s;
                  --mo-bg-elevated: %s;
                  --mo-bg-sidebar: %s;
                  --mo-fg-primary: %s;
                  --mo-fg-secondary: %s;
                  --mo-fg-muted: %s;
                  --mo-border-default: %s;
                  --mo-border-focus: %s;
                  --mo-accent-primary: %s;
                  --mo-accent-hover: %s;
                  --mo-status-success: %s;
                  --mo-status-warning: %s;
                  --mo-status-error: %s;
                  --mo-status-info: %s;
                  --mo-diff-added-bg: %s;
                  --mo-diff-removed-bg: %s;
                  --mo-code-bg: %s;
                  --mo-font-sans: %s;
                  --mo-font-mono: %s;
                  --mo-radius-sm: %s;
                  --mo-radius-md: %s;
                  --mo-radius-lg: %s;
                }
                """.formatted(
                scheme, scheme,
                t.bgCanvas(), t.bgSurface(), t.bgElevated(), t.bgSidebar(),
                t.fgPrimary(), t.fgSecondary(), t.fgMuted(),
                t.borderDefault(), t.borderFocus(), t.accentPrimary(), t.accentHover(),
                t.statusSuccess(), t.statusWarning(), t.statusError(), t.statusInfo(),
                t.diffAddedBg(), t.diffRemovedBg(), t.codeBg(),
                t.fontSans(), t.fontMono(), t.radiusSm(), t.radiusMd(), t.radiusLg()
        );
    }
}
