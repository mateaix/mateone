use serde::{Deserialize, Serialize};

use crate::platform::SystemAppearance;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum ThemeMode {
    System,
    Light,
    #[default]
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ResolvedAppearance {
    Light,
    Dark,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesignTokens {
    pub bg_canvas: String,
    pub bg_surface: String,
    pub bg_elevated: String,
    pub bg_sidebar: String,
    pub fg_primary: String,
    pub fg_secondary: String,
    pub fg_muted: String,
    pub border_default: String,
    pub border_focus: String,
    pub accent_primary: String,
    pub accent_hover: String,
    pub status_success: String,
    pub status_warning: String,
    pub status_error: String,
    pub status_info: String,
    pub diff_added_bg: String,
    pub diff_removed_bg: String,
    pub code_bg: String,
    pub font_sans: String,
    pub font_mono: String,
    pub radius_sm: String,
    pub radius_md: String,
    pub radius_lg: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeDefinition {
    pub id: String,
    pub name: String,
    pub appearance: ResolvedAppearance,
    pub is_builtin: bool,
    pub tokens: DesignTokens,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedTheme {
    pub id: String,
    pub name: String,
    pub requested_mode: ThemeMode,
    pub appearance: ResolvedAppearance,
    pub tokens: DesignTokens,
}

pub fn builtin_themes() -> Vec<ThemeDefinition> {
    vec![
        ThemeDefinition {
            id: "mateone-dark".to_string(),
            name: "MateOne Dark".to_string(),
            appearance: ResolvedAppearance::Dark,
            is_builtin: true,
            tokens: dark_tokens("#0d1117", "#161b22", "#1f2630", "#090d13"),
        },
        ThemeDefinition {
            id: "mateone-midnight-oled".to_string(),
            name: "MateOne Midnight OLED".to_string(),
            appearance: ResolvedAppearance::Dark,
            is_builtin: true,
            tokens: dark_tokens("#000000", "#0a0d12", "#131820", "#030508"),
        },
        ThemeDefinition {
            id: "mateone-high-contrast-dark".to_string(),
            name: "MateOne High Contrast Dark".to_string(),
            appearance: ResolvedAppearance::Dark,
            is_builtin: true,
            tokens: DesignTokens {
                bg_canvas: "#05070a".to_string(),
                bg_surface: "#0f141c".to_string(),
                bg_elevated: "#1b222e".to_string(),
                bg_sidebar: "#000000".to_string(),
                fg_primary: "#ffffff".to_string(),
                fg_secondary: "#e2e8f0".to_string(),
                fg_muted: "#a0aec0".to_string(),
                border_default: "#4a5568".to_string(),
                border_focus: "#63b3ed".to_string(),
                accent_primary: "#38bdf8".to_string(),
                accent_hover: "#7dd3fc".to_string(),
                status_success: "#34d399".to_string(),
                status_warning: "#fbbf24".to_string(),
                status_error: "#f87171".to_string(),
                status_info: "#60a5fa".to_string(),
                diff_added_bg: "rgba(52, 211, 153, 0.22)".to_string(),
                diff_removed_bg: "rgba(248, 113, 113, 0.22)".to_string(),
                code_bg: "#090d14".to_string(),
                font_sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
                    .to_string(),
                font_mono: "'JetBrains Mono', 'SF Mono', Menlo, monospace".to_string(),
                radius_sm: "6px".to_string(),
                radius_md: "10px".to_string(),
                radius_lg: "14px".to_string(),
            },
        },
        ThemeDefinition {
            id: "mateone-light".to_string(),
            name: "MateOne Light".to_string(),
            appearance: ResolvedAppearance::Light,
            is_builtin: true,
            tokens: light_tokens(),
        },
    ]
}

fn dark_tokens(canvas: &str, surface: &str, elevated: &str, sidebar: &str) -> DesignTokens {
    DesignTokens {
        bg_canvas: canvas.to_string(),
        bg_surface: surface.to_string(),
        bg_elevated: elevated.to_string(),
        bg_sidebar: sidebar.to_string(),
        fg_primary: "#f0f6fc".to_string(),
        fg_secondary: "#b1bac4".to_string(),
        fg_muted: "#7d8590".to_string(),
        border_default: "#30363d".to_string(),
        border_focus: "#58a6ff".to_string(),
        accent_primary: "#3b82f6".to_string(),
        accent_hover: "#60a5fa".to_string(),
        status_success: "#2ea043".to_string(),
        status_warning: "#d29922".to_string(),
        status_error: "#f85149".to_string(),
        status_info: "#58a6ff".to_string(),
        diff_added_bg: "rgba(46, 160, 67, 0.18)".to_string(),
        diff_removed_bg: "rgba(248, 81, 73, 0.18)".to_string(),
        code_bg: "#0b0f16".to_string(),
        font_sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            .to_string(),
        font_mono: "'JetBrains Mono', 'SF Mono', Menlo, monospace".to_string(),
        radius_sm: "6px".to_string(),
        radius_md: "10px".to_string(),
        radius_lg: "14px".to_string(),
    }
}

fn light_tokens() -> DesignTokens {
    DesignTokens {
        bg_canvas: "#ffffff".to_string(),
        bg_surface: "#f6f8fa".to_string(),
        bg_elevated: "#ffffff".to_string(),
        bg_sidebar: "#f0f3f6".to_string(),
        fg_primary: "#1f2328".to_string(),
        fg_secondary: "#424a53".to_string(),
        fg_muted: "#6e7781".to_string(),
        border_default: "#d0d7de".to_string(),
        border_focus: "#0969da".to_string(),
        accent_primary: "#2563eb".to_string(),
        accent_hover: "#1d4ed8".to_string(),
        status_success: "#1a7f37".to_string(),
        status_warning: "#9a6700".to_string(),
        status_error: "#cf222e".to_string(),
        status_info: "#0969da".to_string(),
        diff_added_bg: "rgba(26, 127, 55, 0.12)".to_string(),
        diff_removed_bg: "rgba(207, 34, 46, 0.12)".to_string(),
        code_bg: "#f6f8fa".to_string(),
        font_sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            .to_string(),
        font_mono: "'JetBrains Mono', 'SF Mono', Menlo, monospace".to_string(),
        radius_sm: "6px".to_string(),
        radius_md: "10px".to_string(),
        radius_lg: "14px".to_string(),
    }
}

pub fn resolve_theme(
    theme_id: Option<&str>,
    mode: ThemeMode,
    system_appearance: SystemAppearance,
) -> ResolvedTheme {
    let target_appearance = match mode {
        ThemeMode::Dark => ResolvedAppearance::Dark,
        ThemeMode::Light => ResolvedAppearance::Light,
        ThemeMode::System => {
            if system_appearance.is_dark() {
                ResolvedAppearance::Dark
            } else {
                ResolvedAppearance::Light
            }
        }
    };

    let themes = builtin_themes();
    let chosen = theme_id
        .and_then(|id| {
            themes
                .iter()
                .find(|t| t.id == id && t.appearance == target_appearance)
        })
        .or_else(|| {
            themes
                .iter()
                .find(|t| t.appearance == target_appearance)
        })
        .expect("builtin themes always include dark and light");

    ResolvedTheme {
        id: chosen.id.clone(),
        name: chosen.name.clone(),
        requested_mode: mode,
        appearance: chosen.appearance,
        tokens: chosen.tokens.clone(),
    }
}

pub fn to_css_variables(theme: &ResolvedTheme) -> String {
    let t = &theme.tokens;
    let scheme = match theme.appearance {
        ResolvedAppearance::Dark => "dark",
        ResolvedAppearance::Light => "light",
    };
    format!(
        ":root[data-theme=\"{scheme}\"], :root {{\n\
         \x20 color-scheme: {scheme};\n\
         \x20 --mo-bg-canvas: {};\n\
         \x20 --mo-bg-surface: {};\n\
         \x20 --mo-bg-elevated: {};\n\
         \x20 --mo-bg-sidebar: {};\n\
         \x20 --mo-fg-primary: {};\n\
         \x20 --mo-fg-secondary: {};\n\
         \x20 --mo-fg-muted: {};\n\
         \x20 --mo-border-default: {};\n\
         \x20 --mo-border-focus: {};\n\
         \x20 --mo-accent-primary: {};\n\
         \x20 --mo-accent-hover: {};\n\
         \x20 --mo-status-success: {};\n\
         \x20 --mo-status-warning: {};\n\
         \x20 --mo-status-error: {};\n\
         \x20 --mo-status-info: {};\n\
         \x20 --mo-diff-added-bg: {};\n\
         \x20 --mo-diff-removed-bg: {};\n\
         \x20 --mo-code-bg: {};\n\
         \x20 --mo-font-sans: {};\n\
         \x20 --mo-font-mono: {};\n\
         \x20 --mo-radius-sm: {};\n\
         \x20 --mo-radius-md: {};\n\
         \x20 --mo-radius-lg: {};\n\
         }}\n",
        t.bg_canvas,
        t.bg_surface,
        t.bg_elevated,
        t.bg_sidebar,
        t.fg_primary,
        t.fg_secondary,
        t.fg_muted,
        t.border_default,
        t.border_focus,
        t.accent_primary,
        t.accent_hover,
        t.status_success,
        t.status_warning,
        t.status_error,
        t.status_info,
        t.diff_added_bg,
        t.diff_removed_bg,
        t.code_bg,
        t.font_sans,
        t.font_mono,
        t.radius_sm,
        t.radius_md,
        t.radius_lg,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_dark_oled_and_system_fallback() {
        let oled = resolve_theme(
            Some("mateone-midnight-oled"),
            ThemeMode::Dark,
            SystemAppearance::Light,
        );
        assert_eq!(oled.id, "mateone-midnight-oled");
        assert_eq!(oled.appearance, ResolvedAppearance::Dark);
        assert_eq!(oled.tokens.bg_canvas, "#000000");

        let light = resolve_theme(
            Some("mateone-midnight-oled"),
            ThemeMode::System,
            SystemAppearance::Light,
        );
        assert_eq!(light.id, "mateone-light");
        assert_eq!(light.appearance, ResolvedAppearance::Light);

        let css = to_css_variables(&oled);
        assert!(css.contains("color-scheme: dark;"));
        assert!(css.contains("--mo-bg-canvas: #000000;"));
    }
}
