use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::worktree::{
    git_diff_text, inspect_git_context, merge_worktree_into_main, run_git_with_timeout, GitError,
};

const READ_TIMEOUT: Duration = Duration::from_secs(5);
const WRITE_TIMEOUT: Duration = Duration::from_secs(30);

const DEFAULT_GITIGNORE: &str = "\
.mateone-worktrees/
node_modules/
target/
dist/
build/
.DS_Store
Thumbs.db
.env
.env.local
# Heavy 3D / DCC / media binaries (kept visible in File Tree, excluded from auto Git snapshots)
*.blend
*.blend1
*.blend2
*.glb
*.gltf
*.fbx
*.obj
*.mtl
*.usd
*.usdz
*.stl
*.mp4
*.mov
*.mkv
*.exr
*.hdr
*.psd
";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTaskManifestItem {
    pub id: String,
    pub title: String,
    pub done: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectManifest {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub summary: String,
    pub root_path: String,
    pub app_ids: Vec<String>,
    #[serde(default)]
    pub companion_ids: Vec<String>,
    #[serde(default)]
    pub tasks: Vec<ProjectTaskManifestItem>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectManifestRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub app_ids: Option<Vec<String>>,
    #[serde(default)]
    pub companion_ids: Option<Vec<String>>,
    #[serde(default)]
    pub tasks: Option<Vec<ProjectTaskManifestItem>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnsureGitResult {
    pub repo_root: String,
    pub initialized_now: bool,
    pub branch: String,
    pub head_commit: String,
    pub has_changes: bool,
    pub changed_files_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaffoldProjectRequest {
    pub name: String,
    #[serde(default = "default_project_kind")]
    pub kind: String,
    #[serde(default)]
    pub parent_dir: Option<String>,
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub app_ids: Vec<String>,
    #[serde(default)]
    pub locale: Option<String>,
}

fn default_project_kind() -> String {
    "content".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaffoldProjectResult {
    pub manifest: ProjectManifest,
    pub git: EnsureGitResult,
    pub created_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionCheckpointResult {
    pub committed: bool,
    pub commit_hash: String,
    pub short_hash: String,
    pub message: String,
    pub changed_files_count: usize,
    pub timestamp_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionHistoryEntry {
    pub commit_hash: String,
    pub short_hash: String,
    pub title: String,
    pub timestamp_ms: i64,
    pub changed_files: Vec<String>,
    pub files_count: usize,
    pub is_rollback: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionDiffResult {
    pub commit_hash: String,
    pub title: String,
    pub diff_text: String,
    pub changed_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionRollbackResult {
    pub safety_snapshot_hash: Option<String>,
    pub restored_from_hash: String,
    pub new_commit_hash: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDocItem {
    pub rel_path: String,
    pub title: String,
    pub content: String,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SafeWorktreeMergeResponse {
    pub merged: bool,
    pub conflict: bool,
    pub branch: String,
    pub target_branch: String,
    pub cleaned_up: bool,
    pub summary: String,
}

fn run_git_local(repo_dir: &Path, args: &[&str], is_read: bool) -> Result<String, GitError> {
    let timeout = if is_read { READ_TIMEOUT } else { WRITE_TIMEOUT };
    run_git_with_timeout(repo_dir, args, timeout, is_read)
}

pub fn default_projects_base_dir() -> PathBuf {
    if let Ok(explicit) = std::env::var("MATEONE_PROJECTS_DIR") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join("MateOneProjects")
}

/// Scans immediate subdirectories of `base_dir` (defaults to `~/MateOneProjects`) for
/// `.mateone/project/manifest.json` so disk projects are never lost across cache clears or clients.
pub fn discover_disk_projects(base_dir: Option<&Path>) -> Vec<ProjectManifest> {
    let root_dir = base_dir
        .map(PathBuf::from)
        .unwrap_or_else(default_projects_base_dir);
    if !root_dir.is_dir() {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(&root_dir) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let child = entry.path();
        if !child.is_dir() {
            continue;
        }
        let Some(folder_name) = child.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if folder_name.starts_with('.') {
            continue;
        }
        let manifest_path = child.join(".mateone").join("project").join("manifest.json");
        let Ok(raw) = fs::read_to_string(&manifest_path) else {
            continue;
        };
        let Ok(mut manifest) = serde_json::from_str::<ProjectManifest>(&raw) else {
            continue;
        };
        if manifest.id.trim().is_empty() {
            continue;
        }
        if manifest.name.trim().is_empty() {
            manifest.name = folder_name.to_string();
        }
        manifest.root_path = child.display().to_string();
        found.push(manifest);
    }
    found.sort_by(|a, b| {
        b.updated_at_ms
            .cmp(&a.updated_at_ms)
            .then_with(|| a.name.cmp(&b.name))
    });
    found
}

/// Atomically patches metadata (name, summary, appIds, companionIds, tasks) inside an existing
/// project's `.mateone/project/manifest.json` so tasks and bound companions survive cache clears.
pub fn update_project_manifest_meta(
    root: &Path,
    patch: UpdateProjectManifestRequest,
) -> Result<ProjectManifest, String> {
    let manifest_path = root.join(".mateone").join("project").join("manifest.json");
    if !manifest_path.is_file() {
        return Err(format!(
            "project manifest not found at {}",
            manifest_path.display()
        ));
    }
    let raw =
        fs::read_to_string(&manifest_path).map_err(|e| format!("read manifest failed: {e}"))?;
    let mut manifest: ProjectManifest =
        serde_json::from_str(&raw).map_err(|e| format!("parse manifest failed: {e}"))?;
    if let Some(name) = patch.name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        manifest.name = name;
    }
    if let Some(summary) = patch.summary {
        manifest.summary = summary.trim().to_string();
    }
    if let Some(app_ids) = patch.app_ids {
        manifest.app_ids = app_ids
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .take(8)
            .collect();
    }
    if let Some(companion_ids) = patch.companion_ids {
        manifest.companion_ids = companion_ids
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .take(24)
            .collect();
    }
    if let Some(tasks) = patch.tasks {
        manifest.tasks = tasks
            .into_iter()
            .filter(|t| !t.id.trim().is_empty() && !t.title.trim().is_empty())
            .take(200)
            .collect();
    }
    manifest.root_path = root.display().to_string();
    manifest.updated_at_ms = Utc::now().timestamp_millis();
    let json =
        serde_json::to_string_pretty(&manifest).map_err(|e| format!("serialize manifest: {e}"))?;
    let tmp = manifest_path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|e| format!("write temp manifest failed: {e}"))?;
    if let Err(err) = fs::rename(&tmp, &manifest_path) {
        if let Err(copy_err) = fs::copy(&tmp, &manifest_path) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("persist manifest failed: {err}; copy fallback: {copy_err}"));
        }
        let _ = fs::remove_file(&tmp);
    }
    Ok(manifest)
}

pub fn slugify_project_folder(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => '-',
            c if c.is_whitespace() => '-',
            c => c,
        })
        .collect();
    let trimmed = cleaned
        .trim_matches(|c: char| c == '.' || c == '-' || c == '_')
        .chars()
        .take(48)
        .collect::<String>();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        let short = &Uuid::new_v4().simple().to_string()[..6];
        format!("project-{short}")
    } else {
        trimmed
    }
}

fn unique_child_dir(parent: &Path, stem: &str) -> PathBuf {
    let first = parent.join(stem);
    if !first.exists() {
        return first;
    }
    for idx in 2..1000 {
        let candidate = parent.join(format!("{stem}-{idx}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    parent.join(format!("{stem}-{}", &Uuid::new_v4().simple().to_string()[..6]))
}

pub fn is_valid_git_hex(raw: &str) -> bool {
    let trimmed = raw.trim();
    (4..=40).contains(&trimmed.len()) && trimmed.bytes().all(|b| b.is_ascii_hexdigit())
}

fn ensure_repo_git_identity(root: &Path) {
    let has_name = run_git_local(root, &["config", "--local", "user.name"], true)
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);
    if !has_name {
        let _ = run_git_local(root, &["config", "--local", "user.name", "MateOne Local"], false);
    }
    let has_email = run_git_local(root, &["config", "--local", "user.email"], true)
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);
    if !has_email {
        let _ = run_git_local(
            root,
            &["config", "--local", "user.email", "local@mateone.app"],
            false,
        );
    }
}

pub fn ensure_local_git_repo(
    root: &Path,
    initial_message: Option<&str>,
) -> Result<EnsureGitResult, GitError> {
    fs::create_dir_all(root)?;
    let mut initialized_now = false;

    let already_git = run_git_local(root, &["rev-parse", "--show-toplevel"], true).is_ok();
    if !already_git {
        run_git_local(root, &["init"], false)?;
        let _ = run_git_local(root, &["symbolic-ref", "HEAD", "refs/heads/main"], false);
        initialized_now = true;
    }

    ensure_repo_git_identity(root);

    let gitignore = root.join(".gitignore");
    if !gitignore.exists() {
        let _ = fs::write(&gitignore, DEFAULT_GITIGNORE);
    }

    let has_head = run_git_local(root, &["rev-parse", "--verify", "HEAD"], true).is_ok();
    if !has_head {
        let keep_dir = root.join(".mateone").join("project");
        let _ = fs::create_dir_all(&keep_dir);
        let has_any_entry = fs::read_dir(root)
            .map(|mut it| it.any(|e| e.map(|x| x.file_name() != ".git").unwrap_or(false)))
            .unwrap_or(false);
        if !has_any_entry {
            let _ = fs::write(keep_dir.join(".keep"), "");
        }
        run_git_local(root, &["add", "-A"], false)?;
        let msg = initial_message
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("初始化项目工作区");
        run_git_local(root, &["commit", "-m", msg], false)?;
    }

    let ctx = inspect_git_context(root)?;
    Ok(EnsureGitResult {
        repo_root: ctx.repo_root,
        initialized_now,
        branch: ctx.branch,
        head_commit: ctx.head_commit,
        has_changes: ctx.dirty,
        changed_files_count: ctx.changed_files.len(),
    })
}

fn is_zh_locale(locale: Option<&str>) -> bool {
    locale
        .map(|l| l.trim().to_ascii_lowercase().starts_with("zh"))
        .unwrap_or(true)
}

pub fn scaffold_project(req: ScaffoldProjectRequest) -> Result<ScaffoldProjectResult, String> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err("project name cannot be empty".to_string());
    }
    let kind = match req.kind.trim().to_ascii_lowercase().as_str() {
        "code" | "content" | "product" | "business" | "data" => {
            req.kind.trim().to_ascii_lowercase()
        }
        _ => "content".to_string(),
    };
    if let Some(ref raw_slug) = req.slug {
        if raw_slug.contains("..") || raw_slug.contains('/') || raw_slug.contains('\\') {
            return Err("invalid project folder name".to_string());
        }
    }

    let parent = req
        .parent_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_projects_base_dir);
    fs::create_dir_all(&parent).map_err(|e| format!("create projects dir failed: {e}"))?;

    let folder_stem = req
        .slug
        .as_deref()
        .map(slugify_project_folder)
        .unwrap_or_else(|| slugify_project_folder(name));
    let root = unique_child_dir(&parent, &folder_stem);
    let meta_dir = root.join(".mateone").join("project");
    fs::create_dir_all(&meta_dir).map_err(|e| format!("create project meta dir failed: {e}"))?;

    let now_ms = Utc::now().timestamp_millis();
    let project_id = format!("prj_{}", &Uuid::new_v4().simple().to_string()[..10]);
    let summary = req.summary.unwrap_or_default().trim().to_string();
    let zh = is_zh_locale(req.locale.as_deref());

    let manifest = ProjectManifest {
        id: project_id,
        name: name.to_string(),
        kind: kind.clone(),
        summary: summary.clone(),
        root_path: root.display().to_string(),
        app_ids: req.app_ids,
        companion_ids: Vec::new(),
        tasks: Vec::new(),
        created_at_ms: now_ms,
        updated_at_ms: now_ms,
    };

    let mut created_files = Vec::new();
    let write_file = |rel: &str, content: &str, list: &mut Vec<String>| -> Result<(), String> {
        let full = root.join(rel);
        if let Some(p) = full.parent() {
            fs::create_dir_all(p).map_err(|e| format!("mkdir failed for {rel}: {e}"))?;
        }
        fs::write(&full, content).map_err(|e| format!("write failed for {rel}: {e}"))?;
        list.push(rel.to_string());
        Ok(())
    };

    let manifest_json =
        serde_json::to_string_pretty(&manifest).map_err(|e| format!("serialize manifest: {e}"))?;
    write_file(".mateone/project/manifest.json", &manifest_json, &mut created_files)?;

    if !root.join("README.md").exists() {
        let readme = if zh {
            format!(
                "# {name}\n\n{}\n\n- 项目类型：`{kind}`\n- 本地版本保护：已自动启用（仅保存在本机，不会自动上传）\n- 规划与规范文档位于 `.mateone/project/` 目录。\n",
                if summary.is_empty() { "本项目由 MateOne 自动创建并纳入本地版本管理。" } else { &summary }
            )
        } else {
            format!(
                "# {name}\n\n{}\n\n- Project kind: `{kind}`\n- Local version protection: enabled (stored locally only, never pushed automatically)\n- Planning & specs live under `.mateone/project/`.\n",
                if summary.is_empty() { "Created and protected locally by MateOne." } else { &summary }
            )
        };
        write_file("README.md", &readme, &mut created_files)?;
    }

    if kind == "code" {
        if zh {
            write_file(
                ".mateone/project/REQUIREMENTS.md",
                &format!("# 需求说明 — {name}\n\n## 背景与目标\n{}\n\n## 核心需求（MVP）\n- [ ] 待补充\n\n## 非目标（Non-Goals）\n- 本期暂不包含无关功能扩展。\n", if summary.is_empty() { "记录要解决的问题和预期价值。" } else { &summary }),
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/ARCHITECTURE.md",
                &format!("# 架构设计 — {name}\n\n## 目录与模块边界\n- 保持低耦合、职责清晰，优先复用已有模块。\n\n## 关键数据流\n- 待随开发进展补充。\n"),
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/CONVENTIONS.md",
                "# 开发规范\n\n1. 修改前先查看现有代码和约束，禁止重复造轮子。\n2. 每次改动聚焦最小闭环，避免大范围无关重构。\n3. 新逻辑必须附带测试或明确验证步骤。\n4. 严禁提交密钥、密码或临时调试文件。\n",
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/PLAN.md",
                &format!("# 迭代计划 — {name}\n\n## 当前阶段\n- [ ] 确认需求与验收标准\n- [ ] 设计并实现最小改动\n- [ ] 运行测试与自查\n- [ ] 保存阶段安全快照\n"),
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/ACCEPTANCE.md",
                "# 验收标准\n\n- [ ] 核心主流程正常可用\n- [ ] 边界与异常场景已妥善处理\n- [ ] 相关测试与构建全部通过\n- [ ] 代码结构整洁无明显重复\n",
                &mut created_files,
            )?;
        } else {
            write_file(
                ".mateone/project/REQUIREMENTS.md",
                &format!("# Requirements — {name}\n\n## Goal\n{}\n\n## MVP Scope\n- [ ] To be refined\n\n## Non-Goals\n- Keep scope focused and avoid unrelated changes.\n", if summary.is_empty() { "Capture the problem and expected value." } else { &summary }),
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/ARCHITECTURE.md",
                &format!("# Architecture — {name}\n\n## Module Boundaries\n- Keep modules small, decoupled, and reuse existing utilities.\n\n## Data Flow\n- Document key flows as the project evolves.\n"),
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/CONVENTIONS.md",
                "# Coding Conventions\n\n1. Read existing code and reuse helpers before adding new abstractions.\n2. Keep each change minimal and focused.\n3. Verify new behavior with tests or clear checks.\n4. Never commit secrets, tokens, or temporary scratch files.\n",
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/PLAN.md",
                &format!("# Delivery Plan — {name}\n\n## Current Milestone\n- [ ] Confirm requirements & acceptance criteria\n- [ ] Implement minimal clean change\n- [ ] Run checks and review diff\n- [ ] Save milestone snapshot\n"),
                &mut created_files,
            )?;
            write_file(
                ".mateone/project/ACCEPTANCE.md",
                "# Acceptance Criteria\n\n- [ ] Core flow works end-to-end\n- [ ] Edge & error states are handled\n- [ ] Tests and build pass cleanly\n- [ ] No duplicated logic left behind\n",
                &mut created_files,
            )?;
        }
    } else if zh {
        write_file(
            ".mateone/project/BRIEF.md",
            &format!("# 项目简报 — {name}\n\n## 目标与受众\n{}\n\n## 关键成果物\n- 成品文件统一归档于 `deliverables/` 目录。\n", if summary.is_empty() { "描述项目背景、目标读者与核心期望。" } else { &summary }),
            &mut created_files,
        )?;
        write_file(
            ".mateone/project/PLAN.md",
            &format!("# 执行计划 — {name}\n\n- [ ] 梳理素材与核心要求\n- [ ] 生成初稿并保存至 deliverables/\n- [ ] 复核润色并保存里程碑版本\n"),
            &mut created_files,
        )?;
        write_file("deliverables/.gitkeep", "", &mut created_files)?;
    } else {
        write_file(
            ".mateone/project/BRIEF.md",
            &format!("# Project Brief — {name}\n\n## Goal & Audience\n{}\n\n## Deliverables\n- Store final outputs under `deliverables/`.\n", if summary.is_empty() { "Describe the goal, audience, and expected outcome." } else { &summary }),
            &mut created_files,
        )?;
        write_file(
            ".mateone/project/PLAN.md",
            &format!("# Action Plan — {name}\n\n- [ ] Gather inputs and requirements\n- [ ] Produce first draft in deliverables/\n- [ ] Polish and capture milestone snapshot\n"),
            &mut created_files,
        )?;
        write_file("deliverables/.gitkeep", "", &mut created_files)?;
    }

    let init_msg = if zh {
        format!("初始化项目：{name}")
    } else {
        format!("Initialize project: {name}")
    };
    let git = ensure_local_git_repo(&root, Some(&init_msg)).map_err(|e| e.to_string())?;

    Ok(ScaffoldProjectResult {
        manifest,
        git,
        created_files,
    })
}

pub fn create_version_checkpoint(
    root: &Path,
    message: Option<&str>,
) -> Result<VersionCheckpointResult, GitError> {
    ensure_local_git_repo(root, None)?;
    let status = run_git_local(root, &["status", "--porcelain"], true)?;
    let changed_paths: Vec<String> = status
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.chars().skip(3).collect::<String>().trim().replace('\\', "/"))
        .collect();
    let changed_files_count = changed_paths.len();
    let non_manifest_count = changed_paths
        .iter()
        .filter(|p| p.as_str() != ".mateone/project/manifest.json")
        .count();
    let user_visible_count = if non_manifest_count > 0 {
        non_manifest_count
    } else {
        changed_files_count
    };
    let now_ms = Utc::now().timestamp_millis();

    if changed_files_count == 0 {
        let full = run_git_local(root, &["rev-parse", "HEAD"], true)?;
        let short = run_git_local(root, &["rev-parse", "--short", "HEAD"], true)?;
        return Ok(VersionCheckpointResult {
            committed: false,
            commit_hash: full,
            short_hash: short,
            message: message.unwrap_or("").trim().to_string(),
            changed_files_count: 0,
            timestamp_ms: now_ms,
        });
    }

    let msg = message
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("保存安全快照 ({user_visible_count} 个变更文件)"));
    run_git_local(root, &["add", "-A"], false)?;
    run_git_local(root, &["commit", "-m", &msg], false)?;
    let full = run_git_local(root, &["rev-parse", "HEAD"], true)?;
    let short = run_git_local(root, &["rev-parse", "--short", "HEAD"], true)?;
    Ok(VersionCheckpointResult {
        committed: true,
        commit_hash: full,
        short_hash: short,
        message: msg,
        changed_files_count: user_visible_count,
        timestamp_ms: now_ms,
    })
}

pub fn list_version_history(root: &Path, limit: usize) -> Result<Vec<VersionHistoryEntry>, GitError> {
    if !root.exists() {
        return Ok(Vec::new());
    }
    if run_git_local(root, &["rev-parse", "--show-toplevel"], true).is_err() {
        return Ok(Vec::new());
    }
    if run_git_local(root, &["rev-parse", "--verify", "HEAD"], true).is_err() {
        return Ok(Vec::new());
    }

    let lim = limit.clamp(1, 100).to_string();
    let raw = run_git_local(
        root,
        &[
            "log",
            "-n",
            &lim,
            "--format=@@@%H%x1f%h%x1f%ct%x1f%s",
            "--name-only",
        ],
        true,
    )?;

    let mut entries = Vec::new();
    for block in raw.split("@@@") {
        let trimmed = block.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut lines = trimmed.lines();
        let Some(header) = lines.next() else { continue };
        let parts: Vec<&str> = header.split('\x1f').collect();
        if parts.len() < 4 {
            continue;
        }
        let commit_hash = parts[0].trim().to_string();
        let short_hash = parts[1].trim().to_string();
        let ts_sec = parts[2].trim().parse::<i64>().unwrap_or(0);
        let title = parts[3].trim().to_string();
        let changed_files: Vec<String> = lines
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .take(50)
            .map(|l| l.to_string())
            .collect();
        let files_count = changed_files.len();
        let is_rollback = title.starts_with("恢复至版本") || title.starts_with("Restored version");
        entries.push(VersionHistoryEntry {
            commit_hash,
            short_hash,
            title,
            timestamp_ms: ts_sec.saturating_mul(1000),
            changed_files,
            files_count,
            is_rollback,
        });
    }
    Ok(entries)
}

pub fn inspect_version_diff(
    root: &Path,
    commit_hash: Option<&str>,
) -> Result<VersionDiffResult, GitError> {
    if let Some(raw_hash) = commit_hash.map(str::trim).filter(|s| !s.is_empty()) {
        if !is_valid_git_hex(raw_hash) {
            return Err(GitError::InvalidInput("invalid commit hash".to_string()));
        }
        let title = run_git_local(root, &["show", "-s", "--format=%s", raw_hash], true)?;
        let names = run_git_local(
            root,
            &["show", "-m", "--first-parent", "--pretty=format:", "--name-only", raw_hash],
            true,
        )?;
        let changed_files: Vec<String> = names
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(|l| l.to_string())
            .collect();
        let diff_text = run_git_local(
            root,
            &["show", "-m", "--first-parent", "--pretty=format:", "--patch", raw_hash],
            true,
        )?;
        return Ok(VersionDiffResult {
            commit_hash: raw_hash.to_string(),
            title,
            diff_text,
            changed_files,
        });
    }

    let ctx = inspect_git_context(root)?;
    let diff_text = git_diff_text(root, false)?;
    Ok(VersionDiffResult {
        commit_hash: String::new(),
        title: "Uncommitted changes".to_string(),
        diff_text,
        changed_files: ctx.changed_files,
    })
}

pub fn rollback_to_version_safe(
    root: &Path,
    target_hash: &str,
) -> Result<VersionRollbackResult, GitError> {
    let trimmed = target_hash.trim();
    if !is_valid_git_hex(trimmed) {
        return Err(GitError::InvalidInput("invalid target commit hash".to_string()));
    }
    let spec = format!("{trimmed}^{{commit}}");
    let resolved = run_git_local(root, &["rev-parse", "--verify", &spec], true)?;
    let short_hash: String = resolved.chars().take(7).collect();
    let target_title = run_git_local(root, &["show", "-s", "--format=%s", &resolved], true)?;

    ensure_repo_git_identity(root);

    // Step A: Save safety backup if working tree is dirty.
    let status = run_git_local(root, &["status", "--porcelain"], true)?;
    let mut safety_snapshot_hash = None;
    if !status.trim().is_empty() {
        run_git_local(root, &["add", "-A"], false)?;
        run_git_local(root, &["commit", "-m", "回滚前自动备份快照"], false)?;
        safety_snapshot_hash = run_git_local(root, &["rev-parse", "HEAD"], true).ok();
    }

    // Step B: Remove files added after target commit (never touching .mateone-worktrees/).
    let added = run_git_local(
        root,
        &["diff", "--name-only", "--diff-filter=A", &resolved, "HEAD"],
        true,
    )
    .unwrap_or_default();
    for rel in added.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if rel.starts_with(".mateone-worktrees/") || rel == ".mateone-worktrees" {
            continue;
        }
        let target_path = root.join(rel);
        if target_path.is_file() || target_path.is_symlink() {
            let _ = fs::remove_file(&target_path);
        }
    }

    // Step C: Restore all tracked contents from target commit while staying on current branch.
    run_git_local(root, &["checkout", &resolved, "--", "."], false)?;

    // Step D: Record forward restore commit so history is never lost.
    run_git_local(root, &["add", "-A"], false)?;
    let restore_msg = format!("恢复至版本：{target_title} ({short_hash})");
    run_git_local(root, &["commit", "--allow-empty", "-m", &restore_msg], false)?;
    let new_commit_hash = run_git_local(root, &["rev-parse", "HEAD"], true)?;

    Ok(VersionRollbackResult {
        safety_snapshot_hash,
        restored_from_hash: resolved,
        new_commit_hash,
        summary: restore_msg,
    })
}

fn validate_project_doc_rel_path(rel_path: &str) -> Result<String, String> {
    let normalized = rel_path.trim().replace('\\', "/");
    if !normalized.starts_with(".mateone/project/") || !normalized.ends_with(".md") {
        return Err("only markdown files under .mateone/project/ are allowed".to_string());
    }
    let path = Path::new(&normalized);
    if path.is_absolute() {
        return Err("absolute paths are not allowed".to_string());
    }
    for comp in path.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err("path traversal is not allowed".to_string());
        }
    }
    Ok(normalized)
}

pub fn list_project_docs(root: &Path) -> Vec<ProjectDocItem> {
    let meta_dir = root.join(".mateone").join("project");
    let ordered = [
        ("REQUIREMENTS.md", "需求说明"),
        ("ARCHITECTURE.md", "架构设计"),
        ("CONVENTIONS.md", "开发规范"),
        ("BRIEF.md", "项目简报"),
        ("PLAN.md", "执行计划"),
        ("ACCEPTANCE.md", "验收标准"),
    ];
    let mut out = Vec::new();
    for (filename, title) in ordered {
        let full = meta_dir.join(filename);
        if full.is_file() {
            let content = fs::read_to_string(&full).unwrap_or_default();
            out.push(ProjectDocItem {
                rel_path: format!(".mateone/project/{filename}"),
                title: title.to_string(),
                content,
                exists: true,
            });
        }
    }
    out
}

pub fn write_project_doc(
    root: &Path,
    rel_path: &str,
    content: &str,
    auto_checkpoint: bool,
) -> Result<ProjectDocItem, String> {
    let safe_rel = validate_project_doc_rel_path(rel_path)?;
    let full = root.join(&safe_rel);
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create doc dir failed: {e}"))?;
    }
    fs::write(&full, content).map_err(|e| format!("write project doc failed: {e}"))?;
    let title = Path::new(&safe_rel)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("doc.md")
        .to_string();
    if auto_checkpoint {
        let _ = create_version_checkpoint(root, Some(&format!("更新项目文档：{title}")));
    }
    Ok(ProjectDocItem {
        rel_path: safe_rel,
        title,
        content: content.to_string(),
        exists: true,
    })
}

pub fn merge_project_worktree_safe(
    repo_dir: &Path,
    worktree_path: &Path,
    summary: Option<&str>,
    cleanup: bool,
) -> Result<SafeWorktreeMergeResponse, GitError> {
    let wt_branch = run_git_local(worktree_path, &["rev-parse", "--abbrev-ref", "HEAD"], true)
        .unwrap_or_default();
    let target_branch = run_git_local(repo_dir, &["rev-parse", "--abbrev-ref", "HEAD"], true)
        .unwrap_or_else(|_| "main".to_string());

    match merge_worktree_into_main(repo_dir, worktree_path, summary, cleanup) {
        Ok(res) => Ok(SafeWorktreeMergeResponse {
            merged: res.merged,
            conflict: false,
            branch: res.branch,
            target_branch: res.target_branch,
            cleaned_up: res.cleaned_up,
            summary: res.summary,
        }),
        Err(err) => {
            let msg = err.to_string();
            let lower = msg.to_ascii_lowercase();
            if lower.contains("conflict") || lower.contains("merge failed") || lower.contains("automatic merge") {
                let _ = run_git_local(repo_dir, &["merge", "--abort"], false);
                return Ok(SafeWorktreeMergeResponse {
                    merged: false,
                    conflict: true,
                    branch: wt_branch,
                    target_branch,
                    cleaned_up: false,
                    summary: "合并存在内容冲突，已自动取消并保留主项目与并行任务现场，请先对比确认。".to_string(),
                });
            }
            Err(err)
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedDeliverableResult {
    pub rel_path: String,
    pub full_path: String,
    pub bytes_written: usize,
    pub checkpoint: Option<VersionCheckpointResult>,
}

fn sanitize_deliverable_filename(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok("deliverable.md".to_string());
    }
    if trimmed.contains("..") {
        return Err("invalid deliverable filename".to_string());
    }
    let base = trimmed
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(trimmed)
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect();
    let safe = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if safe.is_empty() || safe == "." || safe == ".." {
        return Ok("deliverable.md".to_string());
    }
    let limited: String = safe.chars().take(80).collect();
    Ok(limited)
}

pub fn save_project_deliverable(
    root: &Path,
    filename: &str,
    content: &str,
    auto_checkpoint: bool,
) -> Result<SavedDeliverableResult, String> {
    if !root.exists() {
        return Err("project root directory does not exist".to_string());
    }
    let safe_name = sanitize_deliverable_filename(filename)?;
    let dir = root.join("deliverables");
    fs::create_dir_all(&dir).map_err(|e| format!("create deliverables dir failed: {e}"))?;
    let full = dir.join(&safe_name);
    fs::write(&full, content).map_err(|e| format!("write deliverable failed: {e}"))?;
    let rel_path = format!("deliverables/{safe_name}");
    let checkpoint = if auto_checkpoint {
        create_version_checkpoint(root, Some(&format!("归档成果：{safe_name}"))).ok()
    } else {
        None
    };
    Ok(SavedDeliverableResult {
        rel_path,
        full_path: full.display().to_string(),
        bytes_written: content.len(),
        checkpoint,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scaffold_code_and_content_projects_with_invisible_git() {
        let base = std::env::temp_dir().join(format!(
            "mateone_project_engine_test_{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&base).unwrap();

        let code_res = scaffold_project(ScaffoldProjectRequest {
            name: "Order Service".to_string(),
            kind: "code".to_string(),
            parent_dir: Some(base.display().to_string()),
            slug: None,
            summary: Some("订单核心服务".to_string()),
            app_ids: vec!["full-stack-dev".to_string()],
            locale: Some("zh-CN".to_string()),
        })
        .expect("scaffold code project");

        let code_root = PathBuf::from(&code_res.manifest.root_path);
        assert!(code_root.join(".git").exists());
        assert!(code_root.join(".mateone/project/REQUIREMENTS.md").exists());
        assert!(code_root.join(".mateone/project/ARCHITECTURE.md").exists());
        assert!(code_root.join(".mateone/project/CONVENTIONS.md").exists());
        assert!(code_root.join(".mateone/project/PLAN.md").exists());
        assert!(code_root.join(".mateone/project/ACCEPTANCE.md").exists());
        assert_eq!(code_res.git.branch, "main");
        assert!(!code_res.git.has_changes);

        let content_res = scaffold_project(ScaffoldProjectRequest {
            name: "Q1 Launch Video".to_string(),
            kind: "content".to_string(),
            parent_dir: Some(base.display().to_string()),
            slug: None,
            summary: None,
            app_ids: vec!["short-video".to_string()],
            locale: Some("zh-CN".to_string()),
        })
        .expect("scaffold content project");

        let content_root = PathBuf::from(&content_res.manifest.root_path);
        assert!(content_root.join(".git").exists());
        assert!(content_root.join(".mateone/project/BRIEF.md").exists());
        assert!(content_root.join("deliverables/.gitkeep").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn checkpoint_history_diff_and_safe_rollback_lifecycle() {
        let base = std::env::temp_dir().join(format!(
            "mateone_project_version_test_{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&base).unwrap();

        let res = scaffold_project(ScaffoldProjectRequest {
            name: "Deck Draft".to_string(),
            kind: "content".to_string(),
            parent_dir: Some(base.display().to_string()),
            slug: Some("deck-draft".to_string()),
            summary: Some("路演演示项目".to_string()),
            app_ids: vec!["ppt-studio".to_string()],
            locale: Some("zh-CN".to_string()),
        })
        .unwrap();
        let root = PathBuf::from(&res.manifest.root_path);

        // Clean repo checkpoint should be a no-op
        let noop = create_version_checkpoint(&root, Some("empty")).unwrap();
        assert!(!noop.committed);
        let v1_hash = noop.commit_hash.clone();

        // Add v2 deliverable and commit
        fs::write(root.join("deliverables/outline.md"), "# V2 Outline\n").unwrap();
        let v2 = create_version_checkpoint(&root, Some("完成大纲初稿")).unwrap();
        assert!(v2.committed);
        assert_eq!(v2.changed_files_count, 1);

        // Verify diff for v2
        let diff = inspect_version_diff(&root, Some(&v2.commit_hash)).unwrap();
        assert!(diff.diff_text.contains("V2 Outline"));
        assert!(diff.changed_files.contains(&"deliverables/outline.md".to_string()));

        // Verify --no-ff merge commit diff returns merged file & patch via -m --first-parent
        let wt_dir = root.join(".mateone-worktrees/wt-diff-test");
        fs::create_dir_all(wt_dir.parent().unwrap()).unwrap();
        crate::worktree::create_worktree(&root, &wt_dir, "mateone/wt-diff-test").unwrap();
        fs::write(wt_dir.join("merged_note.txt"), "hello merged diff\n").unwrap();
        let merge_res = merge_project_worktree_safe(&root, &wt_dir, Some("merge note"), true).unwrap();
        assert!(merge_res.merged);
        let head_hash = run_git_local(&root, &["rev-parse", "HEAD"], true).unwrap();
        let merge_diff = inspect_version_diff(&root, Some(&head_hash)).unwrap();
        assert!(merge_diff.changed_files.contains(&"merged_note.txt".to_string()));
        assert!(merge_diff.diff_text.contains("+hello merged diff"));

        // Create uncommitted dirty change, then rollback to v1
        fs::write(root.join("README.md"), "# Dirty Edit\n").unwrap();
        let rb = rollback_to_version_safe(&root, &v1_hash).unwrap();
        assert!(rb.safety_snapshot_hash.is_some());
        assert!(!root.join("deliverables/outline.md").exists());
        let restored_readme = fs::read_to_string(root.join("README.md")).unwrap();
        assert!(restored_readme.contains("# Deck Draft"));

        // History preserves init + v2 + safety snapshot + restore commit
        let history = list_version_history(&root, 20).unwrap();
        assert!(history.len() >= 4);
        assert!(history[0].is_rollback);

        // Project doc validation rejects traversal
        assert!(write_project_doc(&root, "../escape.md", "bad", false).is_err());
        let updated = write_project_doc(
            &root,
            ".mateone/project/BRIEF.md",
            "# Updated Brief\n",
            true,
        )
        .unwrap();
        assert!(updated.content.contains("Updated Brief"));

        // Deliverable archival sanitizes traversal and auto-checkpoints
        assert!(save_project_deliverable(&root, "../evil.md", "nope", false).is_err());
        let archived = save_project_deliverable(
            &root,
            "final-report.md",
            "# Final Deliverable\nContent ready.\n",
            true,
        )
        .expect("archive deliverable");
        assert_eq!(archived.rel_path, "deliverables/final-report.md");
        assert!(root.join("deliverables/final-report.md").exists());
        assert!(archived.checkpoint.as_ref().map(|c| c.committed).unwrap_or(false));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn discovers_scaffolded_projects_and_ignores_invalid_siblings() {
        let base = std::env::temp_dir().join(format!(
            "mateone_discover_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&base).unwrap();

        let p1 = scaffold_project(ScaffoldProjectRequest {
            name: "Alpha Project".into(),
            kind: "code".into(),
            parent_dir: Some(base.display().to_string()),
            slug: Some("alpha".into()),
            summary: Some("First".into()),
            app_ids: vec!["dev".into()],
            locale: Some("en".into()),
        })
        .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(10));
        let p2 = scaffold_project(ScaffoldProjectRequest {
            name: "Beta Project".into(),
            kind: "content".into(),
            parent_dir: Some(base.display().to_string()),
            slug: Some("beta".into()),
            summary: Some("Second".into()),
            app_ids: vec!["docs".into()],
            locale: Some("zh-CN".into()),
        })
        .unwrap();

        // Sibling without manifest and sibling with malformed manifest should be skipped.
        fs::create_dir_all(base.join("plain-folder")).unwrap();
        fs::create_dir_all(base.join("broken/.mateone/project")).unwrap();
        fs::write(base.join("broken/.mateone/project/manifest.json"), "{not-json").unwrap();
        fs::create_dir_all(base.join(".hidden/.mateone/project")).unwrap();
        fs::write(
            base.join(".hidden/.mateone/project/manifest.json"),
            serde_json::to_string(&p1.manifest).unwrap(),
        )
        .unwrap();

        let discovered = discover_disk_projects(Some(&base));
        assert_eq!(discovered.len(), 2);
        assert_eq!(discovered[0].id, p2.manifest.id);
        assert_eq!(discovered[1].id, p1.manifest.id);

        // Updating tasks & companionIds persists in manifest.json and survives rediscovery.
        let updated = update_project_manifest_meta(
            Path::new(&p1.manifest.root_path),
            UpdateProjectManifestRequest {
                companion_ids: Some(vec!["bot_arch".into()]),
                tasks: Some(vec![
                    ProjectTaskManifestItem {
                        id: "t1".into(),
                        title: "Verify MVP".into(),
                        done: false,
                        created_at: 1000,
                    },
                    ProjectTaskManifestItem {
                        id: "t2".into(),
                        title: "Write docs".into(),
                        done: true,
                        created_at: 1001,
                    },
                ]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(updated.companion_ids, vec!["bot_arch"]);
        assert_eq!(updated.tasks.len(), 2);

        let rediscovered = discover_disk_projects(Some(&base));
        assert_eq!(rediscovered[0].id, p1.manifest.id);
        assert_eq!(rediscovered[0].companion_ids, vec!["bot_arch"]);
        assert_eq!(rediscovered[0].tasks.len(), 2);
        assert!(rediscovered[0].tasks[1].done);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn heavy_3d_binaries_are_ignored_by_git_but_visible_in_file_tree() {
        let base = std::env::temp_dir().join(format!(
            "mateone_3d_ignore_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&base).unwrap();

        let proj = scaffold_project(ScaffoldProjectRequest {
            name: "Beijing3D".into(),
            kind: "code".into(),
            parent_dir: Some(base.display().to_string()),
            slug: Some("beijing3d".into()),
            summary: Some("3D scene".into()),
            app_ids: vec!["full-stack-dev".into()],
            locale: Some("zh-CN".into()),
        })
        .unwrap();
        let root = PathBuf::from(&proj.manifest.root_path);
        fs::write(root.join("scene.blend"), b"BLENDER-v400").unwrap();
        fs::write(root.join("city.glb"), b"glTF\x02\x00\x00\x00").unwrap();
        fs::write(root.join("build.py"), "print('hi')\n").unwrap();

        let cp = create_version_checkpoint(&root, None).unwrap();
        assert!(cp.committed);
        assert_eq!(cp.changed_files_count, 1);

        let status = run_git_local(&root, &["status", "--porcelain"], true).unwrap();
        assert!(status.trim().is_empty(), "heavy binaries must stay untracked/ignored");

        let tree = crate::file_browser::list_workspace_tree(&root, 4, 100).unwrap();
        let paths: Vec<&str> = tree.iter().map(|e| e.relative_path.as_str()).collect();
        assert!(paths.contains(&"scene.blend"));
        assert!(paths.contains(&"city.glb"));
        assert!(paths.contains(&"build.py"));

        let _ = fs::remove_dir_all(&base);
    }
}
