use std::collections::{BTreeMap, HashSet};
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QuickCommandItem {
    pub id: String,
    pub label: String,
    pub command: String,
    pub source: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickCommandsDiscoveryResult {
    pub root: String,
    pub commands: Vec<QuickCommandItem>,
}

fn categorize_command(label: &str, command: &str) -> &'static str {
    let joined = format!("{label} {command}").to_lowercase();
    if joined.contains("test") || joined.contains("vitest") || joined.contains("pytest") || joined.contains("spec") {
        "test"
    } else if joined.contains("lint")
        || joined.contains("clippy")
        || joined.contains("typecheck")
        || joined.contains("tsc")
        || joined.contains("fmt")
        || joined.contains("format")
    {
        "lint"
    } else if joined.contains("dev")
        || joined.contains("start")
        || joined.contains("serve")
        || joined.contains("watch")
        || joined.contains("preview")
    {
        "dev"
    } else if joined.contains("build")
        || joined.contains("compile")
        || joined.contains("bundle")
        || joined.contains("dist")
    {
        "build"
    } else {
        "other"
    }
}

fn category_rank(category: &str) -> u8 {
    match category {
        "dev" => 0,
        "test" => 1,
        "lint" => 2,
        "build" => 3,
        _ => 4,
    }
}

fn detect_node_runner(dir: &Path) -> &'static str {
    if dir.join("bun.lockb").exists() || dir.join("bun.lock").exists() {
        "bun"
    } else if dir.join("pnpm-lock.yaml").exists() {
        "pnpm"
    } else if dir.join("yarn.lock").exists() {
        "yarn"
    } else {
        "npm"
    }
}

fn collect_package_json_scripts(
    manifest_dir: &Path,
    rel_prefix: Option<&str>,
    runner: &str,
    out: &mut Vec<QuickCommandItem>,
) {
    let pkg_path = manifest_dir.join("package.json");
    let Ok(raw) = std::fs::read_to_string(&pkg_path) else {
        return;
    };
    let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
        return;
    };
    let Some(scripts) = parsed.get("scripts").and_then(Value::as_object) else {
        return;
    };

    for (name, val) in scripts {
        if val.as_str().unwrap_or("").trim().is_empty() {
            continue;
        }
        let base_cmd = match runner {
            "bun" => format!("bun run {name}"),
            "pnpm" => format!("pnpm {name}"),
            "yarn" => format!("yarn {name}"),
            _ => {
                if name == "test" || name == "start" {
                    format!("npm {name}")
                } else {
                    format!("npm run {name}")
                }
            }
        };
        let command = match rel_prefix {
            Some(prefix) => {
                if prefix.contains(char::is_whitespace) {
                    let quoted = prefix.replace('"', "\\\"");
                    format!("cd \"{quoted}\" && {base_cmd}")
                } else {
                    format!("cd {prefix} && {base_cmd}")
                }
            }
            None => base_cmd,
        };
        let label = match rel_prefix {
            Some(prefix) => format!("{prefix}:{name}"),
            None => name.clone(),
        };
        let category = categorize_command(&label, &command).to_string();
        out.push(QuickCommandItem {
            id: format!("pkg:{label}"),
            label,
            command,
            source: "package.json".to_string(),
            category,
        });
    }
}

fn collect_makefile_targets(root: &Path, out: &mut Vec<QuickCommandItem>) {
    let makefile_path = root.join("Makefile");
    let Ok(raw) = std::fs::read_to_string(&makefile_path) else {
        return;
    };
    let mut seen = HashSet::new();
    for raw_line in raw.lines() {
        if raw_line.starts_with('\t') || raw_line.starts_with(' ') || raw_line.starts_with('#') {
            continue;
        }
        let line = raw_line.split('#').next().unwrap_or("").trim_end();
        let Some((lhs, rhs)) = line.split_once(':') else {
            continue;
        };
        // Skip variable assignments like `FOO := bar`, `FOO ?= bar`, `FOO += bar`, `FOO = bar`.
        if lhs.ends_with(['?', '+', ':']) || rhs.trim_start().starts_with('=') || lhs.contains('=')
        {
            continue;
        }
        let target = lhs.trim();
        if target.is_empty()
            || target.starts_with('.')
            || target.starts_with('_')
            || target.contains('$')
            || target.contains('%')
            || target.contains(' ')
        {
            continue;
        }
        if !seen.insert(target.to_string()) {
            continue;
        }
        let command = format!("make {target}");
        let category = categorize_command(target, &command).to_string();
        out.push(QuickCommandItem {
            id: format!("make:{target}"),
            label: format!("make {target}"),
            command,
            source: "Makefile".to_string(),
            category,
        });
    }
}

fn collect_cargo_commands(root: &Path, out: &mut Vec<QuickCommandItem>) {
    let (has_root_cargo, has_sub_rust_cargo) = (
        root.join("Cargo.toml").exists(),
        root.join("rust").join("Cargo.toml").exists(),
    );
    if !has_root_cargo && !has_sub_rust_cargo {
        return;
    }
    let prefix = if has_root_cargo { "" } else { "cd rust && " };
    let presets = [
        ("cargo:test", "cargo test", format!("{prefix}cargo test --workspace"), "test"),
        (
            "cargo:clippy",
            "cargo clippy",
            format!("{prefix}cargo clippy --workspace --all-targets -- -D warnings"),
            "lint",
        ),
        (
            "cargo:build",
            "cargo build",
            format!("{prefix}cargo build --workspace"),
            "build",
        ),
    ];
    for (id, label, command, category) in presets {
        out.push(QuickCommandItem {
            id: id.to_string(),
            label: label.to_string(),
            command,
            source: "Cargo.toml".to_string(),
            category: category.to_string(),
        });
    }
}

fn collect_python_commands(root: &Path, out: &mut Vec<QuickCommandItem>) {
    if root.join("pyproject.toml").exists() || root.join("pytest.ini").exists() {
        out.push(QuickCommandItem {
            id: "py:pytest".to_string(),
            label: "pytest".to_string(),
            command: "pytest".to_string(),
            source: "pyproject.toml".to_string(),
            category: "test".to_string(),
        });
    }
}

pub fn discover_workspace_quick_commands(root: &Path) -> QuickCommandsDiscoveryResult {
    let mut items = Vec::new();
    let root_runner = detect_node_runner(root);

    collect_package_json_scripts(root, None, root_runner, &mut items);

    // Monorepo sub-manifests (e.g. apps/web) when useful.
    if root.join("apps").is_dir() {
        if let Ok(entries) = std::fs::read_dir(root.join("apps")) {
            let mut dirs: Vec<_> = entries
                .filter_map(Result::ok)
                .filter(|e| e.path().is_dir() && e.path().join("package.json").exists())
                .map(|e| e.path())
                .collect();
            dirs.sort();
            for sub in dirs.into_iter().take(3) {
                if let Some(name) = sub.file_name().and_then(|s| s.to_str()) {
                    let rel = format!("apps/{name}");
                    let sub_runner = if sub.join("pnpm-lock.yaml").exists() {
                        "pnpm"
                    } else if sub.join("package-lock.json").exists() {
                        "npm"
                    } else {
                        root_runner
                    };
                    collect_package_json_scripts(&sub, Some(&rel), sub_runner, &mut items);
                }
            }
        }
    }

    collect_makefile_targets(root, &mut items);
    collect_cargo_commands(root, &mut items);
    collect_python_commands(root, &mut items);

    // Deduplicate by command string while keeping earliest discovery order.
    let mut unique: BTreeMap<String, QuickCommandItem> = BTreeMap::new();
    for item in items {
        unique.entry(item.command.clone()).or_insert(item);
    }
    let mut deduped: Vec<QuickCommandItem> = unique.into_values().collect();
    deduped.sort_by(|a, b| {
        category_rank(&a.category)
            .cmp(&category_rank(&b.category))
            .then_with(|| a.source.cmp(&b.source))
            .then_with(|| a.label.cmp(&b.label))
    });
    deduped.truncate(24);

    QuickCommandsDiscoveryResult {
        root: root.to_string_lossy().to_string(),
        commands: deduped,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct TestDir(PathBuf);
    impl TestDir {
        fn new() -> Self {
            let p = std::env::temp_dir().join(format!("mo-qcmd-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&p).unwrap();
            Self(p)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn discovers_package_json_makefile_and_cargo_scripts() {
        let dir = TestDir::new();
        let root = dir.path();

        std::fs::write(root.join("pnpm-lock.yaml"), "lockfileVersion: '9.0'\n").unwrap();
        std::fs::write(
            root.join("package.json"),
            r#"{"scripts":{"dev":"vite","test":"vitest run","build":"vite build","lint":"eslint ."}}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("Makefile"),
            ".PHONY: check deploy\nVAR := ignore\ncheck:\n\techo ok\n_internal:\n\techo hide\ndeploy:\n\techo ship\n",
        )
        .unwrap();
        std::fs::write(root.join("Cargo.toml"), "[package]\nname=\"demo\"\nversion=\"0.1.0\"\n").unwrap();

        let res = discover_workspace_quick_commands(root);
        let cmds: Vec<&str> = res.commands.iter().map(|c| c.command.as_str()).collect();
        assert!(cmds.contains(&"pnpm dev"));
        assert!(cmds.contains(&"pnpm test"));
        assert!(cmds.contains(&"pnpm build"));
        assert!(cmds.contains(&"pnpm lint"));
        assert!(cmds.contains(&"make check"));
        assert!(cmds.contains(&"make deploy"));
        assert!(!cmds.contains(&"make _internal"));
        assert!(cmds.contains(&"cargo test --workspace"));
        assert!(cmds.contains(&"cargo clippy --workspace --all-targets -- -D warnings"));
    }

    #[test]
    fn detects_sub_app_and_pytest_commands() {
        let dir = TestDir::new();
        let root = dir.path();
        std::fs::create_dir_all(root.join("apps/web")).unwrap();
        std::fs::write(
            root.join("apps/web/package.json"),
            r#"{"scripts":{"test":"vitest run"}}"#,
        )
        .unwrap();
        std::fs::write(root.join("pyproject.toml"), "[project]\nname='pydemo'\n").unwrap();

        let res = discover_workspace_quick_commands(root);
        let cmds: Vec<&str> = res.commands.iter().map(|c| c.command.as_str()).collect();
        assert!(cmds.contains(&"cd apps/web && npm test"));
        assert!(cmds.contains(&"pytest"));
    }

    #[test]
    fn handles_makefile_comments_and_spaced_subfolders() {
        let dir = TestDir::new();
        let root = dir.path();
        std::fs::write(
            root.join("Makefile"),
            "VAR := foo\nbuild: deps # inline := comment\n\techo build\n",
        )
        .unwrap();
        std::fs::create_dir_all(root.join("apps/my app")).unwrap();
        std::fs::write(
            root.join("apps/my app/package.json"),
            r#"{"scripts":{"lint":"eslint ."}}"#,
        )
        .unwrap();

        let res = discover_workspace_quick_commands(root);
        let cmds: Vec<&str> = res.commands.iter().map(|c| c.command.as_str()).collect();
        assert!(cmds.contains(&"make build"));
        assert!(cmds.contains(&"cd \"apps/my app\" && npm run lint"));
    }
}
