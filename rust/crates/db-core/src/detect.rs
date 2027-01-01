use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use regex::Regex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::process::Command;

use crate::error::DbError;
use crate::model::{DbEngine, DbSslMode, DiscoveredDataSource};

const SQLITE_MAGIC: &[u8; 16] = b"SQLite format 3\0";

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedDsn {
    pub engine: DbEngine,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    pub has_password: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    pub ssl_mode: DbSslMode,
    pub detected_by: String,
}

/// Layer 1: parse URI DSN, JDBC URL, libpq key-value string, or SQLite file path.
pub fn parse_dsn_or_input(raw: &str) -> Result<ParsedDsn, DbError> {
    let trimmed = raw.trim().trim_matches('"').trim_matches('\'');
    if trimmed.is_empty() {
        return Err(DbError::InvalidDsn("empty connection input".into()));
    }

    // JDBC prefix strip
    if let Some(after_jdbc) = trimmed.strip_prefix("jdbc:") {
        return parse_jdbc_url(after_jdbc);
    }

    // Standard URI: scheme://...
    if let Some(idx) = trimmed.find("://") {
        let scheme = trimmed[..idx].to_ascii_lowercase();
        let rest = &trimmed[idx + 3..];
        let engine = match DbEngine::from_token(&scheme) {
            Some(e) => e,
            None if scheme == "http" || scheme == "https" => {
                infer_http_engine(rest).ok_or_else(|| {
                    DbError::InvalidDsn(format!("unsupported scheme: {scheme}"))
                })?
            }
            None => {
                return Err(DbError::InvalidDsn(format!("unsupported scheme: {scheme}")));
            }
        };
        if engine == DbEngine::Sqlite {
            let path = rest.split('?').next().unwrap_or(rest).to_string();
            return Ok(ParsedDsn {
                engine,
                host: String::new(),
                port: 0,
                database: Path::new(&path)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("sqlite")
                    .to_string(),
                username: String::new(),
                has_password: false,
                password: None,
                file_path: Some(path),
                ssl_mode: DbSslMode::Disable,
                detected_by: "uri_scheme".into(),
            });
        }
        return parse_authority_and_path(engine, rest, &scheme, "uri_scheme");
    }

    // Local SQLite / DuckDB file path or magic header check
    let candidate_path = Path::new(trimmed);
    if candidate_path.is_file() {
        if has_sqlite_magic(candidate_path) {
            return Ok(file_dsn(DbEngine::Sqlite, trimmed, "sqlite_magic_header"));
        }
        if let Some(ext) = candidate_path.extension().and_then(|e| e.to_str()) {
            let lower = ext.to_ascii_lowercase();
            if matches!(lower.as_str(), "db" | "sqlite" | "sqlite3") {
                return Ok(file_dsn(DbEngine::Sqlite, trimmed, "file_extension"));
            }
            if lower == "duckdb" {
                return Ok(file_dsn(DbEngine::Duckdb, trimmed, "file_extension"));
            }
        }
    } else {
        let lower = trimmed.to_ascii_lowercase();
        if lower.ends_with(".sqlite") || lower.ends_with(".sqlite3") || lower.ends_with(".db") {
            return Ok(file_dsn(DbEngine::Sqlite, trimmed, "file_extension"));
        }
        if lower.ends_with(".duckdb") {
            return Ok(file_dsn(DbEngine::Duckdb, trimmed, "file_extension"));
        }
    }

    // libpq key=value format: host=localhost port=5432 dbname=mydb user=postgres
    if trimmed.contains('=') && (trimmed.contains("host=") || trimmed.contains("dbname=")) {
        let mut host = "127.0.0.1".to_string();
        let mut port = 5432u16;
        let mut database = String::new();
        let mut username = String::new();
        let mut password: Option<String> = None;
        let mut ssl_mode = DbSslMode::Disable;
        for part in trimmed.split_whitespace() {
            if let Some((k, v)) = part.split_once('=') {
                let val = v.trim_matches('\'').trim_matches('"').to_string();
                match k.to_ascii_lowercase().as_str() {
                    "host" => host = val,
                    "port" => {
                        if let Ok(p) = val.parse::<u16>() {
                            port = p;
                        }
                    }
                    "dbname" | "database" => database = val,
                    "user" | "username" => username = val,
                    "password" => {
                        if !val.is_empty() {
                            password = Some(val);
                        }
                    }
                    "sslmode" => ssl_mode = parse_ssl_mode(&val),
                    _ => {}
                }
            }
        }
        return Ok(ParsedDsn {
            engine: DbEngine::Postgresql,
            host,
            port,
            database,
            username,
            has_password: password.is_some(),
            password,
            file_path: None,
            ssl_mode,
            detected_by: "libpq_kv".into(),
        });
    }

    Err(DbError::InvalidDsn(
        "unrecognized DSN format (supports URI, JDBC URL, libpq key=value, or SQLite file path)"
            .into(),
    ))
}

fn parse_jdbc_url(after_jdbc: &str) -> Result<ParsedDsn, DbError> {
    if let Some(rest) = after_jdbc.strip_prefix("sqlite:") {
        let path = rest.split('?').next().unwrap_or(rest).to_string();
        return Ok(file_dsn(DbEngine::Sqlite, &path, "jdbc_url"));
    }
    if let Some(rest) = after_jdbc.strip_prefix("sqlserver://") {
        let (host_port, params) = rest.split_once(';').unwrap_or((rest, ""));
        let (host, port) = split_host_port(host_port, DbEngine::Mssql.default_port());
        let mut database = String::new();
        let mut username = String::new();
        let mut password = None;
        let mut ssl_mode = DbSslMode::Prefer;
        for pair in params.split(';') {
            if let Some((k, v)) = pair.split_once('=') {
                match k.trim().to_ascii_lowercase().as_str() {
                    "databasename" | "database" => database = v.trim().to_string(),
                    "user" | "username" => username = v.trim().to_string(),
                    "password" => {
                        if !v.trim().is_empty() {
                            password = Some(v.trim().to_string());
                        }
                    }
                    "encrypt" => {
                        ssl_mode = if v.eq_ignore_ascii_case("true") {
                            DbSslMode::Require
                        } else {
                            DbSslMode::Disable
                        };
                    }
                    _ => {}
                }
            }
        }
        return Ok(ParsedDsn {
            engine: DbEngine::Mssql,
            host,
            port,
            database,
            username,
            has_password: password.is_some(),
            password,
            file_path: None,
            ssl_mode,
            detected_by: "jdbc_url".into(),
        });
    }
    if let Some(rest) = after_jdbc.strip_prefix("oracle:thin:@") {
        let clean = rest.trim_start_matches("//");
        let (hp, db) = clean
            .split_once('/')
            .or_else(|| clean.rsplit_once(':'))
            .unwrap_or((clean, ""));
        let (host, port) = split_host_port(hp, DbEngine::Oracle.default_port());
        return Ok(ParsedDsn {
            engine: DbEngine::Oracle,
            host,
            port,
            database: db.to_string(),
            username: String::new(),
            has_password: false,
            password: None,
            file_path: None,
            ssl_mode: DbSslMode::Disable,
            detected_by: "jdbc_url".into(),
        });
    }
    if let Some(idx) = after_jdbc.find("://") {
        let scheme = after_jdbc[..idx].to_ascii_lowercase();
        let rest = &after_jdbc[idx + 3..];
        let engine = DbEngine::from_token(&scheme)
            .ok_or_else(|| DbError::InvalidDsn(format!("unsupported JDBC engine: {scheme}")))?;
        return parse_authority_and_path(engine, rest, &scheme, "jdbc_url");
    }
    Err(DbError::InvalidDsn("invalid JDBC URL".into()))
}

fn parse_authority_and_path(
    engine: DbEngine,
    rest: &str,
    scheme: &str,
    detected_by: &str,
) -> Result<ParsedDsn, DbError> {
    let (main, query) = rest.split_once('?').unwrap_or((rest, ""));
    let (authority, path) = main.split_once('/').unwrap_or((main, ""));
    let (userinfo, host_port) = authority
        .rsplit_once('@')
        .map(|(u, h)| (Some(u), h))
        .unwrap_or((None, authority));

    let (username, password) = if let Some(ui) = userinfo {
        if let Some((u, p)) = ui.split_once(':') {
            (percent_decode(u), Some(percent_decode(p)).filter(|s| !s.is_empty()))
        } else {
            (percent_decode(ui), None)
        }
    } else {
        (String::new(), None)
    };

    let (host, port) = split_host_port(host_port, engine.default_port());
    let mut database = percent_decode(path.trim_start_matches('/'));
    let mut ssl_mode = if scheme == "rediss" || scheme == "mongodb+srv" || scheme == "https" {
        DbSslMode::Require
    } else {
        DbSslMode::Disable
    };
    let mut q_user = None;
    let mut q_pass = None;

    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            let kl = k.to_ascii_lowercase();
            let vd = percent_decode(v);
            match kl.as_str() {
                "sslmode" | "ssl-mode" | "ssl" | "tls" => ssl_mode = parse_ssl_mode(&vd),
                "database" | "db" => {
                    if database.is_empty() {
                        database = vd;
                    }
                }
                "user" | "username" => q_user = Some(vd),
                "password" | "pass" => q_pass = Some(vd),
                _ => {}
            }
        }
    }

    let final_user = if username.is_empty() {
        q_user.unwrap_or_default()
    } else {
        username
    };
    let final_pass = password.or(q_pass).filter(|s| !s.is_empty());

    // Infer engine refinement by well-known ports when generic mysql/postgres scheme used
    let refined_engine = match (engine, port) {
        (DbEngine::Mysql, 4000) => DbEngine::Tidb,
        (DbEngine::Mysql, 2881 | 2883) => DbEngine::Oceanbase,
        (DbEngine::Mysql, 9030) => DbEngine::Starrocks,
        (DbEngine::Postgresql, 26257) => DbEngine::Cockroachdb,
        _ => engine,
    };

    Ok(ParsedDsn {
        engine: refined_engine,
        host: if host.is_empty() { "127.0.0.1".into() } else { host },
        port,
        database,
        username: final_user,
        has_password: final_pass.is_some(),
        password: final_pass,
        file_path: None,
        ssl_mode,
        detected_by: detected_by.into(),
    })
}

fn infer_http_engine(rest: &str) -> Option<DbEngine> {
    let main = rest.split(['/', '?']).next().unwrap_or(rest);
    let host_port = main.rsplit_once('@').map(|(_, h)| h).unwrap_or(main);
    let (host, port) = split_host_port(host_port, 0);
    let hl = host.to_ascii_lowercase();
    if matches!(port, 9200 | 9243) || hl.contains("elastic") || hl.contains("opensearch") {
        Some(DbEngine::Elasticsearch)
    } else if matches!(port, 8123 | 8443) || hl.contains("clickhouse") {
        Some(DbEngine::Clickhouse)
    } else {
        None
    }
}

fn file_dsn(engine: DbEngine, path: &str, detected_by: &str) -> ParsedDsn {
    ParsedDsn {
        engine,
        host: String::new(),
        port: 0,
        database: Path::new(path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sqlite")
            .to_string(),
        username: String::new(),
        has_password: false,
        password: None,
        file_path: Some(path.to_string()),
        ssl_mode: DbSslMode::Disable,
        detected_by: detected_by.into(),
    }
}

fn split_host_port(hp: &str, default_port: u16) -> (String, u16) {
    let trimmed = hp.trim();
    if trimmed.starts_with('[') {
        if let Some(end) = trimmed.find(']') {
            let host = trimmed[1..end].to_string();
            let port = trimmed[end + 1..]
                .strip_prefix(':')
                .and_then(|p| p.parse::<u16>().ok())
                .unwrap_or(default_port);
            return (host, port);
        }
    }
    if let Some((h, p)) = trimmed.rsplit_once(':') {
        if let Ok(port) = p.parse::<u16>() {
            return (h.to_string(), port);
        }
    }
    (trimmed.to_string(), default_port)
}

fn parse_ssl_mode(v: &str) -> DbSslMode {
    match v.trim().to_ascii_lowercase().as_str() {
        "disable" | "false" | "0" | "none" | "off" => DbSslMode::Disable,
        "prefer" | "allow" => DbSslMode::Prefer,
        "require" | "true" | "1" | "on" | "verify-ca" => DbSslMode::Require,
        "verify-full" | "verify_full" => DbSslMode::VerifyFull,
        _ => DbSslMode::Prefer,
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn has_sqlite_magic(path: &Path) -> bool {
    let Ok(mut f) = File::open(path) else {
        return false;
    };
    let mut buf = [0u8; 16];
    f.read_exact(&mut buf).is_ok() && &buf == SQLITE_MAGIC
}

/// Layer 2: discover redacted database candidate definitions from workspace config files
/// and well-known developer dotfiles (`~/.pgpass`, `~/.my.cnf`).
pub fn discover_workspace_configs(workspace_root: Option<&Path>) -> Vec<DiscoveredDataSource> {
    let mut found = Vec::new();
    let mut seen = HashSet::new();

    let Ok(dsn_re) = Regex::new(
        r#"(?i)(?:jdbc:)?(?:postgres(?:ql)?|mysql|mariadb|tidb|sqlite|redis(?:s)?|clickhouse|sqlserver|mssql|mongodb(?:\+srv)?)://[^\s"'`<>]+"#,
    ) else {
        return found;
    };

    let push_parsed = |found: &mut Vec<DiscoveredDataSource>,
                       seen: &mut HashSet<String>,
                       parsed: ParsedDsn,
                       source: &str,
                       detail: &str,
                       confidence: u8| {
        let dedup = format!(
            "{}:{}:{}:{}:{}",
            parsed.engine.as_str(),
            parsed.host,
            parsed.port,
            parsed.database,
            parsed.file_path.as_deref().unwrap_or("")
        );
        if !seen.insert(dedup.clone()) {
            return;
        }
        let name = if !parsed.database.is_empty() {
            format!("{} ({})", parsed.engine.display_name(), parsed.database)
        } else {
            format!("{} ({}:{})", parsed.engine.display_name(), parsed.host, parsed.port)
        };
        found.push(DiscoveredDataSource {
            id: format!("disc-{}", &hex_hash(&dedup)[..10]),
            engine: parsed.engine,
            name,
            source: source.to_string(),
            source_detail: detail.to_string(),
            host: parsed.host,
            port: parsed.port,
            database: parsed.database,
            username: parsed.username,
            file_path: parsed.file_path,
            ssl_mode: parsed.ssl_mode,
            has_secret: parsed.has_password,
            secret_preview: if parsed.has_password { Some("****".into()) } else { None },
            detected_version: None,
            detected_variant: None,
            confidence,
        });
    };

    if let Some(root) = workspace_root {
        let candidates = [
            ".env",
            ".env.local",
            ".env.development",
            "docker-compose.yml",
            "docker-compose.yaml",
            "compose.yml",
            "compose.yaml",
            "application.yml",
            "application.properties",
            "src/main/resources/application.yml",
            "src/main/resources/application.properties",
            "prisma/schema.prisma",
        ];
        for rel in candidates {
            let p = root.join(rel);
            let Ok(meta) = fs::metadata(&p) else {
                continue;
            };
            if !meta.is_file() || meta.len() > 512 * 1024 {
                continue;
            }
            let Ok(text) = fs::read_to_string(&p) else {
                continue;
            };
            for m in dsn_re.find_iter(&text) {
                let raw = m.as_str().trim_end_matches([',', ';', ')']);
                if raw.contains("${") || raw.contains("env(") {
                    continue;
                }
                if let Ok(parsed) = parse_dsn_or_input(raw) {
                    push_parsed(&mut found, &mut seen, parsed, "workspace_config", rel, 90);
                }
            }
        }
        // Check shallow SQLite files in workspace root or data/
        for dir in [root.to_path_buf(), root.join("data")] {
            if let Ok(entries) = fs::read_dir(&dir) {
                for entry in entries.flatten().take(64) {
                    let ep = entry.path();
                    if !ep.is_file() {
                        continue;
                    }
                    let ext_ok = ep
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "db" | "sqlite" | "sqlite3"));
                    if ext_ok && has_sqlite_magic(&ep) {
                        let s = ep.to_string_lossy().to_string();
                        push_parsed(
                            &mut found,
                            &mut seen,
                            file_dsn(DbEngine::Sqlite, &s, "sqlite_magic_header"),
                            "workspace_file",
                            &ep.file_name().and_then(|n| n.to_str()).unwrap_or("sqlite").to_string(),
                            95,
                        );
                    }
                }
            }
        }
    }

    // Check ~/.pgpass
    if let Some(home) = dirs_home() {
        let pgpass = home.join(".pgpass");
        if let Ok(text) = fs::read_to_string(&pgpass) {
            for line in text.lines().take(20) {
                let t = line.trim();
                if t.is_empty() || t.starts_with('#') {
                    continue;
                }
                let parts: Vec<&str> = t.splitn(5, ':').collect();
                if parts.len() == 5 {
                    let host = if parts[0] == "*" { "127.0.0.1" } else { parts[0] };
                    let port = parts[1].parse::<u16>().unwrap_or(5432);
                    let db = if parts[2] == "*" { "" } else { parts[2] };
                    let user = if parts[3] == "*" { "" } else { parts[3] };
                    push_parsed(
                        &mut found,
                        &mut seen,
                        ParsedDsn {
                            engine: DbEngine::Postgresql,
                            host: host.to_string(),
                            port,
                            database: db.to_string(),
                            username: user.to_string(),
                            has_password: !parts[4].is_empty(),
                            password: None,
                            file_path: None,
                            ssl_mode: DbSslMode::Prefer,
                            detected_by: "pgpass".into(),
                        },
                        "local_dotfile",
                        "~/.pgpass",
                        75,
                    );
                }
            }
        }
    }

    found
}

/// Layer 3: parallel localhost port + wire-protocol handshake probing and Docker container scan.
pub async fn probe_local_services() -> Vec<DiscoveredDataSource> {
    let probes: &[(u16, DbEngine)] = &[
        (5432, DbEngine::Postgresql),
        (5433, DbEngine::Postgresql),
        (26257, DbEngine::Cockroachdb),
        (3306, DbEngine::Mysql),
        (3307, DbEngine::Mysql),
        (4000, DbEngine::Tidb),
        (2881, DbEngine::Oceanbase),
        (9030, DbEngine::Starrocks),
        (6379, DbEngine::Redis),
        (8123, DbEngine::Clickhouse),
        (1433, DbEngine::Mssql),
        (27017, DbEngine::Mongodb),
    ];

    let mut set = tokio::task::JoinSet::new();
    for &(port, default_engine) in probes {
        set.spawn(async move { probe_tcp_service(port, default_engine).await });
    }

    let mut found = Vec::new();
    let mut seen_ports = HashSet::new();
    while let Some(res) = set.join_next().await {
        if let Ok(Some(item)) = res {
            seen_ports.insert(item.port);
            found.push(item);
        }
    }

    // Opportunistic Docker container inspection (skips silently when docker unavailable)
    for d in discover_docker_databases().await {
        if !seen_ports.contains(&d.port) {
            found.push(d);
        }
    }

    found.sort_by_key(|d| d.port);
    found
}

async fn probe_tcp_service(port: u16, default_engine: DbEngine) -> Option<DiscoveredDataSource> {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    let mut stream = tokio::time::timeout(Duration::from_millis(220), TcpStream::connect(addr))
        .await
        .ok()?
        .ok()?;

    let mut engine = default_engine;
    let mut version = None;
    let mut variant = None;

    match default_engine.wire_family() {
        crate::model::DbWireFamily::MysqlWire => {
            if let Some((v, var)) = sniff_mysql_greeting(&mut stream).await {
                let vl = var.to_ascii_lowercase();
                if vl.contains("tidb") {
                    engine = DbEngine::Tidb;
                } else if vl.contains("mariadb") {
                    engine = DbEngine::Mariadb;
                } else if vl.contains("oceanbase") {
                    engine = DbEngine::Oceanbase;
                } else if vl.contains("starrocks") {
                    engine = DbEngine::Starrocks;
                } else if vl.contains("doris") {
                    engine = DbEngine::Doris;
                }
                version = Some(v);
                variant = Some(var);
            }
        }
        crate::model::DbWireFamily::PostgresWire => {
            // Send PG SSLRequest (len=8, code=80877103)
            let ssl_req: [u8; 8] = [0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f];
            if stream.write_all(&ssl_req).await.is_ok() {
                let mut byte = [0u8; 1];
                if let Ok(Ok(1)) =
                    tokio::time::timeout(Duration::from_millis(200), stream.read(&mut byte)).await
                {
                    if byte[0] == b'S' || byte[0] == b'N' {
                        variant = Some(if byte[0] == b'S' {
                            "PostgreSQL (TLS capable)".into()
                        } else {
                            "PostgreSQL (plain)".into()
                        });
                    }
                }
            }
        }
        crate::model::DbWireFamily::RedisResp => {
            if stream.write_all(b"*1\r\n$4\r\nPING\r\n").await.is_ok() {
                let mut buf = [0u8; 64];
                if let Ok(Ok(n)) =
                    tokio::time::timeout(Duration::from_millis(200), stream.read(&mut buf)).await
                {
                    let resp = String::from_utf8_lossy(&buf[..n]);
                    if resp.starts_with("+PONG") {
                        variant = Some("Redis / Valkey".into());
                    } else if resp.contains("NOAUTH") {
                        variant = Some("Redis / Valkey (auth required)".into());
                    }
                }
            }
        }
        crate::model::DbWireFamily::ClickHouseHttp => {
            let req = b"GET /ping HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n";
            if stream.write_all(req).await.is_ok() {
                let mut buf = [0u8; 128];
                if let Ok(Ok(n)) =
                    tokio::time::timeout(Duration::from_millis(250), stream.read(&mut buf)).await
                {
                    let resp = String::from_utf8_lossy(&buf[..n]);
                    if resp.contains("Ok.") {
                        variant = Some("ClickHouse HTTP".into());
                    }
                }
            }
        }
        _ => {}
    }

    let id_seed = format!("local:{}:{port}", engine.as_str());
    Some(DiscoveredDataSource {
        id: format!("disc-{}", &hex_hash(&id_seed)[..10]),
        engine,
        name: format!("Local {} (:{port})", engine.display_name()),
        source: "local_port".into(),
        source_detail: format!("127.0.0.1:{port}"),
        host: "127.0.0.1".into(),
        port,
        database: String::new(),
        username: String::new(),
        file_path: None,
        ssl_mode: DbSslMode::Disable,
        has_secret: false,
        secret_preview: None,
        detected_version: version,
        detected_variant: variant,
        confidence: 85,
    })
}

/// Parses a MySQL initial handshake packet (protocol v10) to extract server_version string.
pub fn parse_mysql_greeting_bytes(buf: &[u8]) -> Option<(String, String)> {
    // 3 bytes length + 1 byte seq + 1 byte protocol_version (0x0a) + null-terminated version
    if buf.len() < 7 || buf[3] != 0 || buf[4] != 0x0a {
        return None;
    }
    let rest = &buf[5..];
    let nul = rest.iter().position(|&b| b == 0)?;
    let ver = std::str::from_utf8(&rest[..nul]).ok()?.trim().to_string();
    if ver.is_empty() {
        return None;
    }
    let vl = ver.to_ascii_lowercase();
    let variant = if vl.contains("tidb") {
        "TiDB"
    } else if vl.contains("mariadb") {
        "MariaDB"
    } else if vl.contains("oceanbase") {
        "OceanBase"
    } else if vl.contains("starrocks") {
        "StarRocks"
    } else if vl.contains("doris") {
        "Apache Doris"
    } else {
        "MySQL"
    };
    Some((ver, variant.to_string()))
}

async fn sniff_mysql_greeting(stream: &mut TcpStream) -> Option<(String, String)> {
    let mut buf = [0u8; 256];
    let n = tokio::time::timeout(Duration::from_millis(250), stream.read(&mut buf))
        .await
        .ok()?
        .ok()?;
    parse_mysql_greeting_bytes(&buf[..n])
}

async fn discover_docker_databases() -> Vec<DiscoveredDataSource> {
    let Ok(Ok(output)) = tokio::time::timeout(
        Duration::from_millis(800),
        Command::new("docker")
            .args(["ps", "--format", "{{.Names}}\t{{.Image}}\t{{.Ports}}"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output(),
    )
    .await
    else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut out = Vec::new();
    for line in text.lines() {
        let mut cols = line.split('\t');
        let (Some(name), Some(image), Some(ports)) = (cols.next(), cols.next(), cols.next()) else {
            continue;
        };
        let img_l = image.to_ascii_lowercase();
        let engine = if img_l.contains("postgres") || img_l.contains("timescale") {
            if img_l.contains("timescale") { DbEngine::Timescaledb } else { DbEngine::Postgresql }
        } else if img_l.contains("mariadb") {
            DbEngine::Mariadb
        } else if img_l.contains("tidb") {
            DbEngine::Tidb
        } else if img_l.contains("mysql") {
            DbEngine::Mysql
        } else if img_l.contains("redis") {
            DbEngine::Redis
        } else if img_l.contains("valkey") {
            DbEngine::Valkey
        } else if img_l.contains("clickhouse") {
            DbEngine::Clickhouse
        } else if img_l.contains("mongo") {
            DbEngine::Mongodb
        } else if img_l.contains("mssql") || img_l.contains("sqlserver") {
            DbEngine::Mssql
        } else if img_l.contains("cockroach") {
            DbEngine::Cockroachdb
        } else {
            continue;
        };
        let host_port = extract_docker_host_port(ports).unwrap_or_else(|| engine.default_port());
        let seed = format!("docker:{name}:{host_port}");
        out.push(DiscoveredDataSource {
            id: format!("disc-{}", &hex_hash(&seed)[..10]),
            engine,
            name: format!("Docker: {name}"),
            source: "docker".into(),
            source_detail: image.to_string(),
            host: "127.0.0.1".into(),
            port: host_port,
            database: String::new(),
            username: String::new(),
            file_path: None,
            ssl_mode: DbSslMode::Disable,
            has_secret: false,
            secret_preview: None,
            detected_version: None,
            detected_variant: Some(image.to_string()),
            confidence: 88,
        });
    }
    out
}

fn extract_docker_host_port(ports: &str) -> Option<u16> {
    let re = Regex::new(r":(\d+)->").ok()?;
    let cap = re.captures(ports)?;
    cap.get(1)?.as_str().parse::<u16>().ok()
}

fn dirs_home() -> Option<std::path::PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(std::path::PathBuf::from)
}

fn hex_hash(s: &str) -> String {
    // Lightweight deterministic FNV-1a 64-bit hex id (no extra dep needed)
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}
