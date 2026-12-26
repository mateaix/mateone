use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use crate::project_runtime::{build_augmented_path, resolve_binary_in_augmented_path};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolchainItem {
    pub id: String,
    pub display_name: String,
    pub purpose_zh: String,
    pub purpose_en: String,
    pub installed: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    pub source: Option<String>, // "managed" | "system"
    pub can_auto_install: bool,
    pub install_command: Option<String>,
    pub manual_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolchainsReport {
    pub platform: String,
    pub package_manager: Option<String>,
    pub managed_runtime_dir: String,
    pub items: Vec<ToolchainItem>,
}

#[derive(Debug, Deserialize)]
pub struct InstallToolchainRequest {
    pub id: String,
}

struct ToolchainSpec {
    id: &'static str,
    bin: &'static str,
    display_name: &'static str,
    purpose_zh: &'static str,
    purpose_en: &'static str,
    brew_args: &'static [&'static str],
    winget_id: &'static str,
    manual_url: &'static str,
}

const SPECS: &[ToolchainSpec] = &[
    ToolchainSpec {
        id: "node",
        bin: "node",
        display_name: "Node.js",
        purpose_zh: "运行网页应用、前端构建、新闻采集与 npx MCP 工具",
        purpose_en: "Run web apps, front-end builds, scripts, and npx MCP servers",
        brew_args: &["install", "node"],
        winget_id: "OpenJS.NodeJS.LTS",
        manual_url: "https://nodejs.org/",
    },
    ToolchainSpec {
        id: "python3",
        bin: "python3",
        display_name: "Python 3",
        purpose_zh: "运行静态网页预览、数据分析脚本与 Blender 插件生态",
        purpose_en: "Run local static previews, data scripts, and Python tooling",
        brew_args: &["install", "python"],
        winget_id: "Python.Python.3.12",
        manual_url: "https://www.python.org/downloads/",
    },
    ToolchainSpec {
        id: "uv",
        bin: "uv",
        display_name: "uv / uvx",
        purpose_zh: "零配置拉起 blender-mcp、网页抓取等 Python MCP 服务",
        purpose_en: "Zero-config launcher for uvx MCP servers like blender-mcp",
        brew_args: &["install", "uv"],
        winget_id: "astral-sh.uv",
        manual_url: "https://docs.astral.sh/uv/getting-started/installation/",
    },
    ToolchainSpec {
        id: "git",
        bin: "git",
        display_name: "Git",
        purpose_zh: "为每个项目提供无感本地快照、改动审查与一键回滚",
        purpose_en: "Powers invisible local snapshots, diffs, and safe rollbacks",
        brew_args: &["install", "git"],
        winget_id: "Git.Git",
        manual_url: "https://git-scm.com/downloads",
    },
    ToolchainSpec {
        id: "blender",
        bin: "blender",
        display_name: "Blender 3D",
        purpose_zh: "3D 建筑建模、材质灯光渲染与 .glb 模型导出",
        purpose_en: "Procedural 3D modeling, rendering, and .glb export",
        brew_args: &["install", "--cask", "blender"],
        winget_id: "BlenderFoundation.Blender",
        manual_url: "https://www.blender.org/download/",
    },
];

fn managed_runtime_dir() -> String {
    std::env::var_os("HOME")
        .map(|h| PathBuf::from(h).join(".mateone").join("runtimes"))
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| "~/.mateone/runtimes".into())
}

fn detect_package_manager() -> Option<&'static str> {
    #[cfg(target_os = "macos")]
    {
        if resolve_binary_in_augmented_path("brew").is_some() {
            return Some("brew");
        }
    }
    #[cfg(target_os = "windows")]
    {
        if resolve_binary_in_augmented_path("winget").is_some() {
            return Some("winget");
        }
    }
    #[cfg(target_os = "linux")]
    {
        if resolve_binary_in_augmented_path("apt-get").is_some() {
            return Some("apt-get");
        }
        if resolve_binary_in_augmented_path("dnf").is_some() {
            return Some("dnf");
        }
    }
    None
}

fn probe_version(bin: &PathBuf) -> Option<String> {
    let mut child = Command::new(bin)
        .arg("--version")
        .env("PATH", build_augmented_path())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + Duration::from_secs(2);
    while Instant::now() < deadline {
        if let Ok(Some(_)) = child.try_wait() {
            break;
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    let _ = child.kill();
    let out = child.wait_with_output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .or_else(|| {
            String::from_utf8_lossy(&out.stderr)
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .map(|_| "")
        })?;
    if line.is_empty() {
        let err = String::from_utf8_lossy(&out.stderr);
        return err
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .map(|l| l.chars().take(48).collect());
    }
    Some(line.chars().take(48).collect())
}

fn inspect_one(spec: &ToolchainSpec, pkg_mgr: Option<&str>, managed_dir: &str) -> ToolchainItem {
    let resolved = resolve_binary_in_augmented_path(spec.bin);
    let installed = resolved.is_some();
    let path_str = resolved.as_ref().map(|p| p.to_string_lossy().to_string());
    let source = path_str.as_deref().map(|p| {
        if p.starts_with(managed_dir) {
            "managed".to_string()
        } else {
            "system".to_string()
        }
    });
    let version = resolved.as_ref().and_then(probe_version);
    let (can_auto_install, install_command) = match pkg_mgr {
        Some("brew") => (true, Some(format!("brew {}", spec.brew_args.join(" ")))),
        Some("winget") => (
            true,
            Some(format!(
                "winget install --id {} --accept-package-agreements --accept-source-agreements",
                spec.winget_id
            )),
        ),
        _ => (false, None),
    };

    ToolchainItem {
        id: spec.id.into(),
        display_name: spec.display_name.into(),
        purpose_zh: spec.purpose_zh.into(),
        purpose_en: spec.purpose_en.into(),
        installed,
        version,
        path: path_str,
        source,
        can_auto_install,
        install_command,
        manual_url: spec.manual_url.into(),
    }
}

pub fn inspect_toolchains() -> ToolchainsReport {
    let pkg_mgr = detect_package_manager();
    let managed = managed_runtime_dir();
    let items = SPECS
        .iter()
        .map(|s| inspect_one(s, pkg_mgr, &managed))
        .collect();
    ToolchainsReport {
        platform: std::env::consts::OS.into(),
        package_manager: pkg_mgr.map(|s| s.into()),
        managed_runtime_dir: managed,
        items,
    }
}

pub fn install_toolchain_sync(id: &str) -> Result<serde_json::Value, (StatusCode, String)> {
    let clean = id.trim().to_ascii_lowercase();
    let Some(spec) = SPECS.iter().find(|s| s.id == clean) else {
        return Err((StatusCode::BAD_REQUEST, format!("Unknown toolchain: {id}")));
    };
    let pkg_mgr = detect_package_manager();
    let managed = managed_runtime_dir();

    let (ok, output, error) = match pkg_mgr {
        Some("brew") => {
            let brew = resolve_binary_in_augmented_path("brew")
                .unwrap_or_else(|| PathBuf::from("brew"));
            match Command::new(brew)
                .args(spec.brew_args)
                .env("PATH", build_augmented_path())
                .output()
            {
                Ok(out) => {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    let combined = format!("{stdout}\n{stderr}")
                        .trim()
                        .chars()
                        .rev()
                        .take(1200)
                        .collect::<String>()
                        .chars()
                        .rev()
                        .collect::<String>();
                    if out.status.success() {
                        (true, combined, None)
                    } else {
                        (false, combined, Some(format!("brew exited with {}", out.status)))
                    }
                }
                Err(e) => (false, String::new(), Some(e.to_string())),
            }
        }
        Some("winget") => match Command::new("winget")
            .args([
                "install",
                "--id",
                spec.winget_id,
                "--accept-package-agreements",
                "--accept-source-agreements",
            ])
            .output()
        {
            Ok(out) => {
                let stdout = String::from_utf8_lossy(&out.stdout).to_string();
                if out.status.success() {
                    (true, stdout, None)
                } else {
                    (false, stdout, Some(format!("winget exited with {}", out.status)))
                }
            }
            Err(e) => (false, String::new(), Some(e.to_string())),
        },
        _ => (
            false,
            String::new(),
            Some(format!(
                "No supported package manager found. Please install {} from {}",
                spec.display_name, spec.manual_url
            )),
        ),
    };

    let item = inspect_one(spec, pkg_mgr, &managed);
    Ok(serde_json::json!({
        "ok": ok && item.installed,
        "id": spec.id,
        "item": item,
        "output": output,
        "error": error,
        "manualUrl": spec.manual_url,
    }))
}

pub fn toolchain_routes() -> Router<crate::server::RuntimeAppState> {
    Router::new()
        .route("/v1/toolchains/status", get(handle_status))
        .route("/v1/toolchains/install", post(handle_install))
}

async fn handle_status() -> impl IntoResponse {
    let report = tokio::task::spawn_blocking(inspect_toolchains)
        .await
        .unwrap_or_else(|_| ToolchainsReport {
            platform: std::env::consts::OS.into(),
            package_manager: None,
            managed_runtime_dir: managed_runtime_dir(),
            items: Vec::new(),
        });
    (StatusCode::OK, Json(serde_json::to_value(report).unwrap()))
}

async fn handle_install(Json(req): Json<InstallToolchainRequest>) -> impl IntoResponse {
    let id = req.id;
    match tokio::task::spawn_blocking(move || install_toolchain_sync(&id)).await {
        Ok(Ok(val)) => (StatusCode::OK, Json(val)),
        Ok(Err((code, msg))) => (code, Json(serde_json::json!({ "error": msg }))),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_all_core_toolchains_with_metadata() {
        let report = inspect_toolchains();
        assert_eq!(report.items.len(), 5);
        for required in ["node", "python3", "uv", "git", "blender"] {
            let item = report.items.iter().find(|i| i.id == required).unwrap();
            assert!(!item.display_name.is_empty());
            assert!(item.manual_url.starts_with("https://"));
        }
    }

    #[test]
    fn rejects_unknown_toolchain_id() {
        let err = install_toolchain_sync("rm -rf /").unwrap_err();
        assert_eq!(err.0, StatusCode::BAD_REQUEST);
        assert!(err.1.contains("Unknown toolchain"));
    }
}
