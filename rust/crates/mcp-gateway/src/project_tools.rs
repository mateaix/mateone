use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::host::McpGatewayHost;
use crate::jsonrpc::{McpToolCallResult, McpToolDefinition};

const ALLOWED_SPEC_DOCS: &[&str] = &[
    "REQUIREMENTS.md",
    "ARCHITECTURE.md",
    "CONVENTIONS.md",
    "PLAN.md",
    "ACCEPTANCE.md",
    "BRIEF.md",
    "README.md",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestTaskStub {
    #[serde(default)]
    done: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestStub {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    kind: String,
    #[serde(default)]
    summary: String,
    #[serde(default)]
    tasks: Vec<ManifestTaskStub>,
    #[serde(default)]
    updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummaryHit {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub root_path: String,
    pub summary: String,
    pub open_tasks: usize,
    pub total_tasks: usize,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecDocEntry {
    pub doc: String,
    pub first_line: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSpecResult {
    pub project_id: String,
    pub project_name: String,
    pub root_path: String,
    pub doc: Option<String>,
    pub content: Option<String>,
    pub available_docs: Vec<SpecDocEntry>,
}

fn resolve_projects_base_dir() -> PathBuf {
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

fn truncate_chars(raw: &str, max_chars: usize) -> String {
    if raw.chars().count() > max_chars {
        let mut out: String = raw.chars().take(max_chars).collect();
        out.push('…');
        out
    } else {
        raw.to_string()
    }
}

fn spec_doc_path(root: &Path, doc: &str) -> PathBuf {
    if doc == "README.md" {
        root.join("README.md")
    } else {
        root.join(".mateone").join("project").join(doc)
    }
}

pub fn list_disk_projects(base_dir: Option<&Path>) -> Vec<ProjectSummaryHit> {
    let root_dir = base_dir
        .map(PathBuf::from)
        .unwrap_or_else(resolve_projects_base_dir);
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
        let Ok(manifest) = serde_json::from_str::<ManifestStub>(&raw) else {
            continue;
        };
        if manifest.id.trim().is_empty() {
            continue;
        }
        let total_tasks = manifest.tasks.len();
        let open_tasks = manifest.tasks.iter().filter(|t| !t.done).count();
        found.push(ProjectSummaryHit {
            id: manifest.id,
            name: if manifest.name.trim().is_empty() {
                folder_name.to_string()
            } else {
                manifest.name
            },
            kind: manifest.kind,
            root_path: child.display().to_string(),
            summary: manifest.summary,
            open_tasks,
            total_tasks,
            updated_at_ms: manifest.updated_at_ms,
        });
    }
    found.sort_by(|a, b| {
        b.updated_at_ms
            .cmp(&a.updated_at_ms)
            .then_with(|| a.name.cmp(&b.name))
    });
    found
}

pub fn read_project_spec(
    base_dir: Option<&Path>,
    project_ref: &str,
    doc_name: Option<&str>,
) -> Result<ProjectSpecResult, String> {
    let trimmed_ref = project_ref.trim();
    if trimmed_ref.is_empty() {
        return Err("project name, id, or path is required".to_string());
    }
    let projects = list_disk_projects(base_dir);
    let lower_ref = trimmed_ref.to_lowercase();
    let hit = projects
        .into_iter()
        .find(|p| p.id.to_lowercase() == lower_ref || p.name.to_lowercase() == lower_ref);

    let (project_id, project_name, root) = if let Some(p) = hit {
        (p.id, p.name, PathBuf::from(p.root_path))
    } else {
        let candidate = PathBuf::from(trimmed_ref);
        let manifest_path = candidate.join(".mateone").join("project").join("manifest.json");
        if !candidate.is_dir() || !manifest_path.is_file() {
            return Err(format!("project not found: {trimmed_ref}"));
        }
        let raw = fs::read_to_string(&manifest_path)
            .map_err(|e| format!("failed to read project manifest: {e}"))?;
        let stub: ManifestStub = serde_json::from_str(&raw)
            .map_err(|e| format!("failed to parse project manifest: {e}"))?;
        (stub.id, stub.name, candidate)
    };

    let available_docs: Vec<SpecDocEntry> = ALLOWED_SPEC_DOCS
        .iter()
        .filter_map(|&doc| {
            let full = spec_doc_path(&root, doc);
            if !full.is_file() {
                return None;
            }
            let first_line = fs::read_to_string(&full)
                .ok()
                .and_then(|s| {
                    s.lines()
                        .map(str::trim)
                        .find(|l| !l.is_empty())
                        .map(|l| truncate_chars(l, 120))
                })
                .unwrap_or_default();
            Some(SpecDocEntry {
                doc: doc.to_string(),
                first_line,
            })
        })
        .collect();

    let requested = doc_name.map(str::trim).filter(|s| !s.is_empty());
    if let Some(req_doc) = requested {
        if req_doc.contains('/') || req_doc.contains('\\') || req_doc.contains("..") {
            return Err("invalid spec document name".to_string());
        }
        let Some(&canonical_doc) = ALLOWED_SPEC_DOCS
            .iter()
            .find(|&&d| d.eq_ignore_ascii_case(req_doc))
        else {
            return Err(format!(
                "unsupported spec document '{req_doc}'; allowed: {}",
                ALLOWED_SPEC_DOCS.join(", ")
            ));
        };
        let full = spec_doc_path(&root, canonical_doc);
        if !full.is_file() {
            return Err(format!("spec document not found: {canonical_doc}"));
        }
        let content = fs::read_to_string(&full)
            .map_err(|e| format!("failed to read {canonical_doc}: {e}"))?;
        return Ok(ProjectSpecResult {
            project_id,
            project_name,
            root_path: root.display().to_string(),
            doc: Some(canonical_doc.to_string()),
            content: Some(truncate_chars(&content, 8_000)),
            available_docs,
        });
    }

    let default_doc = ["REQUIREMENTS.md", "BRIEF.md", "README.md"]
        .into_iter()
        .find(|d| available_docs.iter().any(|entry| entry.doc == *d));
    let default_content = default_doc.and_then(|d| {
        fs::read_to_string(spec_doc_path(&root, d))
            .ok()
            .map(|c| truncate_chars(&c, 4_000))
    });

    Ok(ProjectSpecResult {
        project_id,
        project_name,
        root_path: root.display().to_string(),
        doc: default_doc.map(String::from),
        content: default_content,
        available_docs,
    })
}

pub fn install_project_tools(host: &McpGatewayHost) {
    host.register_tool(
        McpToolDefinition {
            name: "project_list".to_string(),
            description: "List MateOne local managed projects discovered on disk with task counts"
                .to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {}
            }),
            server_id: Some("mateone-projects".to_string()),
        },
        Arc::new(|_args| {
            let projects = list_disk_projects(None);
            let count = projects.len();
            let text = if projects.is_empty() {
                "No local MateOne projects found.".to_string()
            } else {
                projects
                    .iter()
                    .map(|p| {
                        let task_info = if p.total_tasks > 0 {
                            format!(" ({}/{} open tasks)", p.open_tasks, p.total_tasks)
                        } else {
                            String::new()
                        };
                        format!("- {} [{}]{}: {}", p.name, p.kind, task_info, p.root_path)
                    })
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            McpToolCallResult::text(
                text,
                Some(json!({ "count": count, "projects": projects })),
            )
        }),
    );

    host.register_tool(
        McpToolDefinition {
            name: "project_read_spec".to_string(),
            description: "Read a MateOne project's spec docs (REQUIREMENTS.md, ARCHITECTURE.md, CONVENTIONS.md, PLAN.md, ACCEPTANCE.md, BRIEF.md, README.md)"
                .to_string(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": "Project name, id, or directory path" },
                    "doc": { "type": "string", "description": "Optional spec filename (e.g. REQUIREMENTS.md)" }
                },
                "required": ["project"]
            }),
            server_id: Some("mateone-projects".to_string()),
        },
        Arc::new(|args| {
            let project = args.get("project").and_then(|v| v.as_str()).unwrap_or("");
            let doc = args.get("doc").and_then(|v| v.as_str());
            match read_project_spec(None, project, doc) {
                Ok(res) => {
                    let header = match res.doc.as_deref() {
                        Some(d) => format!("{} / {}", res.project_name, d),
                        None => res.project_name.clone(),
                    };
                    let body = res.content.as_deref().unwrap_or("(no spec content)");
                    let text = format!("# {header}\n\n{body}");
                    McpToolCallResult::text(text, Some(serde_json::to_value(&res).unwrap_or(json!({}))))
                }
                Err(err) => McpToolCallResult::error(err),
            }
        }),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_project(base: &Path, folder: &str, id: &str, name: &str, req_doc: &str) -> PathBuf {
        let root = base.join(folder);
        let meta = root.join(".mateone/project");
        fs::create_dir_all(&meta).unwrap();
        let manifest = json!({
            "id": id,
            "name": name,
            "kind": "code",
            "summary": "Demo summary",
            "rootPath": root.display().to_string(),
            "appIds": ["full-stack-dev"],
            "tasks": [
                { "id": "t1", "title": "Task 1", "done": false, "createdAt": 100 },
                { "id": "t2", "title": "Task 2", "done": true, "createdAt": 101 }
            ],
            "createdAtMs": 100,
            "updatedAtMs": 200
        });
        fs::write(meta.join("manifest.json"), manifest.to_string()).unwrap();
        fs::write(meta.join("REQUIREMENTS.md"), req_doc).unwrap();
        fs::write(root.join("README.md"), "# Readme").unwrap();
        root
    }

    #[test]
    fn lists_projects_reads_specs_and_blocks_traversal() {
        let base = std::env::temp_dir().join(format!(
            "mateone_proj_tools_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let alpha_path = seed_project(&base, "Alpha", "prj_a", "Alpha App", "# Alpha Reqs\nShip fast.");
        seed_project(&base, "Beta", "prj_b", "Beta Docs", "# Beta Reqs\nStay clear.");
        fs::create_dir_all(base.join("not-a-project")).unwrap();

        let list = list_disk_projects(Some(&base));
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].open_tasks, 1);
        assert_eq!(list[0].total_tasks, 2);

        // Read by project name
        let by_name = read_project_spec(Some(&base), "alpha app", Some("REQUIREMENTS.md")).unwrap();
        assert_eq!(by_name.project_id, "prj_a");
        assert!(by_name.content.unwrap().contains("Ship fast."));

        // Read default doc by direct path
        let by_path = read_project_spec(Some(&base), &alpha_path.display().to_string(), None).unwrap();
        assert_eq!(by_path.doc.as_deref(), Some("REQUIREMENTS.md"));
        assert_eq!(by_path.available_docs.len(), 2);

        // Traversal and invalid doc rejected
        assert!(read_project_spec(Some(&base), "Alpha App", Some("../manifest.json")).is_err());
        assert!(read_project_spec(Some(&base), "Alpha App", Some("SECRET.txt")).is_err());
        assert!(read_project_spec(Some(&base), "Nonexistent", None).is_err());

        let _ = fs::remove_dir_all(&base);
    }
}
