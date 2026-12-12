use mateone_collections::FxHashMap;
use serde::{Deserialize, Serialize};

/// Supported UI/API locales with English (`en`) as the primary default and fallback.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum Locale {
    #[default]
    #[serde(rename = "en")]
    En,
    #[serde(rename = "zh-CN")]
    ZhCn,
    #[serde(rename = "ja")]
    Ja,
    #[serde(rename = "es")]
    Es,
}

impl Locale {
    pub const ALL: [Locale; 4] = [Locale::En, Locale::ZhCn, Locale::Ja, Locale::Es];

    pub fn code(self) -> &'static str {
        match self {
            Locale::En => "en",
            Locale::ZhCn => "zh-CN",
            Locale::Ja => "ja",
            Locale::Es => "es",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Locale::En => "English",
            Locale::ZhCn => "简体中文",
            Locale::Ja => "日本語",
            Locale::Es => "Español",
        }
    }

    pub fn from_code(raw: &str) -> Self {
        let norm = raw.trim().to_ascii_lowercase();
        if norm.starts_with("zh") {
            Locale::ZhCn
        } else if norm.starts_with("ja") {
            Locale::Ja
        } else if norm.starts_with("es") {
            Locale::Es
        } else {
            Locale::En
        }
    }

    /// Parses an HTTP `Accept-Language` header respecting q-weights and falling back to `en`.
    pub fn from_accept_language(header: &str) -> Self {
        let mut best: Option<(f32, Locale)> = None;
        for part in header.split(',') {
            let mut segments = part.trim().split(';');
            let tag = segments.next().unwrap_or("").trim();
            if tag.is_empty() || tag == "*" {
                continue;
            }
            let mut q = 1.0_f32;
            for param in segments {
                let param = param.trim();
                if let Some(val) = param.strip_prefix("q=") {
                    if let Ok(parsed) = val.parse::<f32>() {
                        q = parsed;
                    }
                }
            }
            let norm = tag.to_ascii_lowercase();
            let candidate = if norm.starts_with("en") {
                Some(Locale::En)
            } else if norm.starts_with("zh") {
                Some(Locale::ZhCn)
            } else if norm.starts_with("ja") {
                Some(Locale::Ja)
            } else if norm.starts_with("es") {
                Some(Locale::Es)
            } else {
                None
            };
            if let Some(loc) = candidate {
                match best {
                    None => best = Some((q, loc)),
                    Some((best_q, _)) if q > best_q => best = Some((q, loc)),
                    _ => {}
                }
            }
        }
        best.map(|(_, l)| l).unwrap_or(Locale::En)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocaleDescriptor {
    pub code: String,
    pub display_name: String,
    pub is_primary: bool,
}

pub struct I18nCatalog {
    entries: FxHashMap<&'static str, [&'static str; 4]>,
}

impl Default for I18nCatalog {
    fn default() -> Self {
        Self::new()
    }
}

impl I18nCatalog {
    pub fn new() -> Self {
        let mut entries = FxHashMap::default();
        // Order: [en (primary), zh-CN, ja, es]
        entries.insert(
            "app.tagline",
            [
                "MateOne — Multi-platform AI Agent Workspace",
                "MateOne —— 多端 AI Agent 工作空间",
                "MateOne — マルチプラットフォーム AI エージェントワークスペース",
                "MateOne — Espacio de trabajo de agentes IA multiplataforma",
            ],
        );
        entries.insert(
            "auth.welcome",
            [
                "Welcome back, {name}",
                "欢迎回来，{name}",
                "おかえりなさい、{name}",
                "Bienvenido de nuevo, {name}",
            ],
        );
        entries.insert(
            "auth.invalid_credentials",
            [
                "Invalid username or password",
                "用户名或密码错误",
                "ユーザー名またはパスワードが正しくありません",
                "Usuario o contraseña inválidos",
            ],
        );
        entries.insert(
            "auth.unauthorized",
            [
                "Authentication required",
                "需要登录认证",
                "認証が必要です",
                "Se requiere autenticación",
            ],
        );
        entries.insert(
            "auth.local_skip_label",
            [
                "Continue locally without account (Skip Login)",
                "跳过登录（使用本机模式）",
                "ログインをスキップ（ローカルモード）",
                "Continuar localmente sin cuenta (Omitir inicio)",
            ],
        );
        entries.insert(
            "theme.dark_mode",
            [
                "Dark Mode",
                "暗黑模式",
                "ダークモード",
                "Modo oscuro",
            ],
        );
        entries.insert(
            "theme.light_mode",
            [
                "Light Mode",
                "浅色模式",
                "ライトモード",
                "Modo claro",
            ],
        );
        entries.insert(
            "theme.system_mode",
            [
                "Follow System",
                "跟随系统",
                "システムに合わせる",
                "Seguir al sistema",
            ],
        );
        entries.insert(
            "inbox.section.inbox",
            ["Inbox", "待处理", "受信トレイ", "Bandeja"],
        );
        entries.insert(
            "inbox.section.working",
            ["Working", "进行中", "作業中", "En curso"],
        );
        entries.insert(
            "inbox.section.snoozed",
            ["Snoozed", "稍后处理", "スヌーズ中", "Pospuesto"],
        );
        entries.insert(
            "inbox.section.archived",
            ["Archived", "已归档", "アーカイブ済み", "Archivado"],
        );
        entries.insert(
            "error.not_found",
            [
                "Requested resource was not found",
                "请求的资源不存在",
                "指定されたリソースが見つかりません",
                "No se encontró el recurso solicitado",
            ],
        );
        entries.insert(
            "error.bad_request",
            [
                "Invalid request payload",
                "请求参数无效",
                "リクエストの形式が無効です",
                "Solicitud no válida",
            ],
        );
        entries.insert(
            "models.title",
            [
                "Model Providers & Pool",
                "模型供应商与订阅池",
                "モデルプロバイダーとプール",
                "Proveedores de modelos y pool",
            ],
        );
        Self { entries }
    }

    pub fn supported_locales() -> Vec<LocaleDescriptor> {
        Locale::ALL
            .iter()
            .map(|l| LocaleDescriptor {
                code: l.code().to_string(),
                display_name: l.display_name().to_string(),
                is_primary: *l == Locale::En,
            })
            .collect()
    }

    pub fn translate(&self, locale: Locale, key: &str, params: &[(&str, &str)]) -> String {
        let idx = match locale {
            Locale::En => 0,
            Locale::ZhCn => 1,
            Locale::Ja => 2,
            Locale::Es => 3,
        };
        let template = self
            .entries
            .get(key)
            .map(|arr| {
                let v = arr[idx];
                if v.is_empty() {
                    arr[0]
                } else {
                    v
                }
            })
            .unwrap_or(key);

        let mut out = template.to_string();
        for (k, v) in params {
            let needle = format!("{{{k}}}");
            out = out.replace(&needle, v);
        }
        out
    }

    pub fn bundle(&self, locale: Locale) -> FxHashMap<String, String> {
        let mut map = FxHashMap::default();
        for &key in self.entries.keys() {
            map.insert(key.to_string(), self.translate(locale, key, &[]));
        }
        map
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn english_is_primary_and_accept_language_negotiates_correctly() {
        assert_eq!(Locale::default(), Locale::En);
        assert_eq!(Locale::from_accept_language(""), Locale::En);
        assert_eq!(Locale::from_accept_language("fr-FR,de;q=0.9"), Locale::En);
        assert_eq!(
            Locale::from_accept_language("zh-CN,zh;q=0.9,en;q=0.8"),
            Locale::ZhCn
        );
        assert_eq!(
            Locale::from_accept_language("en-US;q=0.6,ja;q=0.95"),
            Locale::Ja
        );
    }

    #[test]
    fn catalog_interpolates_and_falls_back_to_english_for_unknown_keys() {
        let catalog = I18nCatalog::new();
        assert_eq!(
            catalog.translate(Locale::En, "auth.welcome", &[("name", "Alex")]),
            "Welcome back, Alex"
        );
        assert_eq!(
            catalog.translate(Locale::ZhCn, "auth.welcome", &[("name", "Alex")]),
            "欢迎回来，Alex"
        );
        assert_eq!(
            catalog.translate(Locale::En, "missing.key", &[]),
            "missing.key"
        );
    }
}
