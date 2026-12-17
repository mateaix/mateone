//! Local HTTP origin allowlist and bearer token guard shared across local Rust services.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LocalRequestVerdict {
    Allow,
    ForbiddenOrigin,
    UnauthorizedToken,
}

impl LocalRequestVerdict {
    pub fn into_http_error(self) -> Option<(u16, &'static str)> {
        match self {
            Self::Allow => None,
            Self::ForbiddenOrigin => Some((403, "Forbidden origin")),
            Self::UnauthorizedToken => Some((401, "Unauthorized")),
        }
    }
}

fn normalize_origin(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_ascii_lowercase()
}

fn is_valid_optional_port(port_part: &str) -> bool {
    if port_part.is_empty() {
        return false;
    }
    matches!(port_part.parse::<u16>(), Ok(p) if p > 0)
}

fn is_loopback_http_origin(norm: &str) -> bool {
    let rest = if let Some(r) = norm.strip_prefix("http://") {
        r
    } else if let Some(r) = norm.strip_prefix("https://") {
        r
    } else {
        return false;
    };

    if rest.is_empty() || rest.contains('/') || rest.contains('@') || rest.contains('?') {
        return false;
    }

    if let Some(after_v6) = rest.strip_prefix("[::1]") {
        if after_v6.is_empty() {
            return true;
        }
        return after_v6
            .strip_prefix(':')
            .map(is_valid_optional_port)
            .unwrap_or(false);
    }

    let (host, port_opt) = match rest.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (rest, None),
    };

    if host != "localhost" && host != "127.0.0.1" && host != "tauri.localhost" {
        return false;
    }

    match port_opt {
        None => true,
        Some(port) => is_valid_optional_port(port),
    }
}

pub fn extra_allowed_origins_from_env() -> Vec<String> {
    std::env::var("MATEONE_LOCAL_CORS_ORIGINS")
        .ok()
        .map(|raw| {
            raw.split(',')
                .map(normalize_origin)
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

pub fn is_allowed_local_origin(origin: &str, extra_allowed: &[String]) -> bool {
    let norm = normalize_origin(origin);
    if norm.is_empty() || norm == "null" {
        return false;
    }
    if norm == "tauri://localhost" || is_loopback_http_origin(&norm) {
        return true;
    }
    extra_allowed.iter().any(|allowed| {
        let a = normalize_origin(allowed);
        a == "*" || (!a.is_empty() && a == norm)
    })
}

pub fn is_allowed_local_origin_env(origin: &str) -> bool {
    let extra = extra_allowed_origins_from_env();
    is_allowed_local_origin(origin, &extra)
}

pub fn configured_local_token() -> Option<String> {
    std::env::var("MATEONE_LOCAL_TOKEN")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn is_authorized_local_request(
    expected_token: Option<&str>,
    authorization_header: Option<&str>,
    x_token_header: Option<&str>,
) -> bool {
    let Some(expected) = expected_token.map(str::trim).filter(|s| !s.is_empty()) else {
        return true;
    };

    if let Some(tok) = x_token_header.map(str::trim).filter(|s| !s.is_empty()) {
        if constant_time_eq(tok.as_bytes(), expected.as_bytes()) {
            return true;
        }
    }

    if let Some(auth) = authorization_header.map(str::trim) {
        if let Some((scheme, bearer)) = auth.split_once(' ') {
            if scheme.eq_ignore_ascii_case("bearer")
                && constant_time_eq(bearer.trim().as_bytes(), expected.as_bytes())
            {
                return true;
            }
        }
    }

    false
}

pub fn check_local_request_headers(
    method: &str,
    path: &str,
    origin_header: Option<&str>,
    authorization_header: Option<&str>,
    x_token_header: Option<&str>,
    extra_allowed_origins: &[String],
    expected_token: Option<&str>,
) -> LocalRequestVerdict {
    if let Some(origin) = origin_header {
        if !is_allowed_local_origin(origin, extra_allowed_origins) {
            return LocalRequestVerdict::ForbiddenOrigin;
        }
    }

    if !method.eq_ignore_ascii_case("OPTIONS")
        && path != "/health"
        && !is_authorized_local_request(expected_token, authorization_header, x_token_header)
    {
        return LocalRequestVerdict::UnauthorizedToken;
    }

    LocalRequestVerdict::Allow
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_loopback_and_tauri_origins_and_rejects_evil_domains() {
        let none: Vec<String> = Vec::new();
        assert!(is_allowed_local_origin("http://localhost:5173", &none));
        assert!(is_allowed_local_origin("http://127.0.0.1:5173/", &none));
        assert!(is_allowed_local_origin("https://127.0.0.1:8443", &none));
        assert!(is_allowed_local_origin("http://[::1]:5173", &none));
        assert!(is_allowed_local_origin("tauri://localhost", &none));
        assert!(is_allowed_local_origin("https://tauri.localhost", &none));

        assert!(!is_allowed_local_origin("", &none));
        assert!(!is_allowed_local_origin("null", &none));
        assert!(!is_allowed_local_origin("https://evil.example.com", &none));
        assert!(!is_allowed_local_origin("http://localhost.evil.com", &none));
        assert!(!is_allowed_local_origin("http://127.0.0.1.attacker.io:5173", &none));
        assert!(!is_allowed_local_origin("http://127.0.0.1:abc", &none));
        assert!(!is_allowed_local_origin("http://127.0.0.1:0", &none));
        assert!(!is_allowed_local_origin("http://user@127.0.0.1:5173", &none));

        let extra = vec!["https://studio.example.org/".to_string()];
        assert!(is_allowed_local_origin("https://studio.example.org", &extra));
        assert!(!is_allowed_local_origin("https://other.example.org", &extra));
    }

    #[test]
    fn validates_bearer_and_x_mateone_token_headers() {
        assert!(is_authorized_local_request(None, None, None));
        assert!(!is_authorized_local_request(Some("secret-123"), None, None));
        assert!(!is_authorized_local_request(
            Some("secret-123"),
            Some("Bearer wrong"),
            None
        ));
        assert!(is_authorized_local_request(
            Some("secret-123"),
            Some("bearer secret-123"),
            None
        ));
        assert!(is_authorized_local_request(
            Some("secret-123"),
            None,
            Some("secret-123")
        ));
    }

    #[test]
    fn enforces_origin_before_health_and_token_on_protected_routes() {
        let extra = Vec::new();
        assert_eq!(
            check_local_request_headers(
                "GET",
                "/health",
                Some("https://evil.example.com"),
                None,
                None,
                &extra,
                None,
            ),
            LocalRequestVerdict::ForbiddenOrigin
        );
        assert_eq!(
            check_local_request_headers(
                "GET",
                "/health",
                Some("http://127.0.0.1:5173"),
                None,
                None,
                &extra,
                Some("tok-1"),
            ),
            LocalRequestVerdict::Allow
        );
        assert_eq!(
            check_local_request_headers(
                "POST",
                "/v1/cli/turns/stream",
                Some("http://127.0.0.1:5173"),
                None,
                None,
                &extra,
                Some("tok-1"),
            ),
            LocalRequestVerdict::UnauthorizedToken
        );
        assert_eq!(
            check_local_request_headers(
                "POST",
                "/v1/cli/turns/stream",
                Some("http://127.0.0.1:5173"),
                Some("Bearer tok-1"),
                None,
                &extra,
                Some("tok-1"),
            ),
            LocalRequestVerdict::Allow
        );
    }
}
