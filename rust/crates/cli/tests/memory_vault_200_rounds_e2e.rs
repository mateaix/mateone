use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use mateone_agent_runtime::local_store::LocalWorkspaceStore;
use mateone_agent_runtime::server::{build_router as build_runtime_router, RuntimeAppState};
use mateone_mcp_gateway::server::{build_router as build_mcp_router, McpGatewayState};
use serde_json::{json, Value};

fn walk_md_files(dir: &Path, out: &mut Vec<std::path::PathBuf>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for ent in rd.flatten() {
        let p = ent.path();
        if p.is_dir() {
            walk_md_files(&p, out);
        } else if p.extension().and_then(|s| s.to_str()) == Some("md") {
            out.push(p);
        }
    }
}

async fn mcp_call(client: &reqwest::Client, mcp_url: &str, id: u64, name: &str, args: Value) -> Value {
    let resp = client
        .post(format!("{mcp_url}/mcp"))
        .json(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "tools/call",
            "params": {
                "name": name,
                "arguments": args
            }
        }))
        .send()
        .await
        .expect("mcp tools/call send");
    assert!(resp.status().is_success(), "mcp status {}", resp.status());
    let body: Value = resp.json().await.expect("mcp json");
    assert!(body.get("error").is_none(), "mcp error on round {id} ({name}): {body}");
    let is_err = body
        .pointer("/result/isError")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    assert!(!is_err, "tool returned isError on round {id} ({name}): {body}");
    body
}

#[tokio::test]
async fn memory_vault_full_stack_200_rounds_e2e() {
    let tmp_dir = std::env::temp_dir().join(format!(
        "mateone-vault-200r-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&tmp_dir).unwrap();
    let store_path = tmp_dir.join("workspace-store.json");
    let local_store = Arc::new(LocalWorkspaceStore::open_at(&store_path));
    let rt_state = RuntimeAppState::with_local_store(local_store);
    let rt_app = build_runtime_router(rt_state.clone());

    let rt_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let rt_addr = rt_listener.local_addr().unwrap();
    let rt_url = format!("http://{rt_addr}");
    tokio::spawn(async move {
        let _ = axum::serve(rt_listener, rt_app).await;
    });

    let mcp_state = McpGatewayState::with_runtime_base_url(rt_url.clone());
    let mcp_app = build_mcp_router(mcp_state);
    let mcp_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mcp_addr = mcp_listener.local_addr().unwrap();
    let mcp_url = format!("http://{mcp_addr}");
    tokio::spawn(async move {
        let _ = axum::serve(mcp_listener, mcp_app).await;
    });

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .unwrap();

    // Verify tools/list advertises all 5 Knowledge Vault MCP tools
    let list_resp: Value = client
        .post(format!("{mcp_url}/mcp"))
        .json(&json!({ "jsonrpc": "2.0", "id": 0, "method": "tools/list" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let tool_names: Vec<String> = list_resp
        .pointer("/result/tools")
        .and_then(|v| v.as_array())
        .unwrap()
        .iter()
        .filter_map(|t| t.get("name").and_then(|n| n.as_str()).map(String::from))
        .collect();
    for required in [
        "memory_search",
        "memory_save",
        "memory_evolve",
        "memory_feedback",
        "memory_vault_sync",
    ] {
        assert!(tool_names.contains(&required.to_string()), "missing MCP tool: {required}");
    }

    let mut latencies_ms = Vec::with_capacity(200);
    let mut created_ids: Vec<String> = Vec::new();
    let mut pending_ids: Vec<String> = Vec::new();
    let mut total_dlp_redactions = 0u64;
    let t_total = Instant::now();

    // Rounds 1-50: Real SSH host & DB connection upserts -> auto-crystallize Vault entities
    for r in 1..=50u64 {
        let t0 = Instant::now();
        if r % 2 == 1 {
            let id = format!("host-{r}");
            let resp = client
                .post(format!("{rt_url}/v1/ssh/hosts"))
                .json(&json!({
                    "id": id,
                    "name": format!("prod-web-{r}"),
                    "group": "prod",
                    "hostname": format!("10.20.0.{r}"),
                    "port": 22,
                    "username": "ops",
                    "authMethod": "private-key",
                    "passwordSecret": format!("SshDecoyPass_{r}!")
                }))
                .send()
                .await
                .unwrap();
            assert!(resp.status().is_success(), "ssh upsert round {r}: {}", resp.status());
        } else {
            let host_ref = format!("host-{}", r - 1);
            let resp = client
                .post(format!("{rt_url}/v1/db/connections"))
                .json(&json!({
                    "id": format!("conn-{r}"),
                    "name": format!("billing-pg-{r}"),
                    "engine": "postgresql",
                    "environment": "dev",
                    "host": format!("10.30.0.{r}"),
                    "port": 5432,
                    "database": "billing",
                    "username": "app",
                    "passwordSecret": format!("DbDecoyPass_{r}!"),
                    "sshHostId": host_ref,
                    "readOnlyLock": true
                }))
                .send()
                .await
                .unwrap();
            assert!(resp.status().is_success(), "db upsert round {r}: {}", resp.status());
        }
        latencies_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }

    // Wait briefly for spawned non-blocking asset auto-crystallization tasks
    tokio::time::sleep(Duration::from_millis(350)).await;

    // Rounds 51-110: MCP memory_evolve (low-risk + decoy secrets) & memory_save (runbooks/incidents)
    for r in 51..=110u64 {
        let t0 = Instant::now();
        if r % 2 == 1 {
            let idx = (r - 51) % 25 * 2 + 1;
            let body = mcp_call(
                &client,
                &mcp_url,
                r,
                "memory_evolve",
                json!({
                    "entityType": "ssh_host",
                    "entityRef": format!("ssh:host-{idx}"),
                    "title": format!("prod-web-{idx}（SSH 主机）"),
                    "content": format!(
                        "Nginx upstream tuned for round {r}.\npostgres://admin:EvolveSecret{r}@10.0.0.1/db\nexport TOKEN=sk-live-secret1234567890abcd{r}\n\n## 人工沉淀与踩坑笔记\nKeepalive verified round {r}."
                    ),
                    "riskLevel": "low",
                    "lowRiskUpdates": { "worker_connections": "4096" },
                    "linkedEntities": [format!("db:conn-{}", idx + 1)]
                }),
            )
            .await;
            let dlp = body
                .pointer("/result/structuredContent/dlpRedactions")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            total_dlp_redactions += dlp;
            assert!(dlp >= 2, "expected DLP redactions on round {r}: {body}");
            if let Some(eid) = body.pointer("/result/structuredContent/entry/id").and_then(|v| v.as_str()) {
                created_ids.push(eid.to_string());
            }
        } else {
            let idx = (r - 50) % 25 * 2 + 1;
            let body = mcp_call(
                &client,
                &mcp_url,
                r,
                "memory_save",
                json!({
                    "title": format!("Runbook 502 Triage #{r}"),
                    "entityType": "runbook",
                    "entityRef": format!("rb:{r}"),
                    "content": format!("Check [[ssh:host-{idx}]] and [[db:conn-{}]] for pool saturation.", idx + 1),
                    "tags": ["runbook", "502"]
                }),
            )
            .await;
            if let Some(eid) = body.pointer("/result/structuredContent/id").and_then(|v| v.as_str()) {
                created_ids.push(eid.to_string());
            }
        }
        latencies_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }

    // Rounds 111-140: High-risk contradictions -> inbox/ pending_review -> resolve approve/reject
    for r in 111..=140u64 {
        let t0 = Instant::now();
        if r <= 125 {
            let idx = ((r - 111) % 10) * 2 + 1;
            let body = mcp_call(
                &client,
                &mcp_url,
                r,
                "memory_evolve",
                json!({
                    "entityType": "ssh_host",
                    "entityRef": format!("ssh:host-{idx}"),
                    "title": format!("prod-web-{idx} Role Migration #{r}"),
                    "content": format!("High-risk role change proposed at round {r}: decommission proxy."),
                    "riskLevel": "high"
                }),
            )
            .await;
            let action = body.pointer("/result/structuredContent/action").and_then(|v| v.as_str()).unwrap_or("");
            assert_eq!(action, "queued_review", "round {r} should queue review");
            let cid = body.pointer("/result/structuredContent/entry/id").and_then(|v| v.as_str()).unwrap().to_string();
            pending_ids.push(cid);
        } else {
            let cid = pending_ids.pop().unwrap();
            let act = if r % 2 == 0 { "approve" } else { "reject" };
            let resp = client
                .post(format!("{rt_url}/v1/memory/{cid}/resolve-evolution"))
                .json(&json!({ "action": act }))
                .send()
                .await
                .unwrap();
            assert!(resp.status().is_success(), "resolve round {r}: {}", resp.status());
        }
        latencies_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }

    // Rounds 141-180: MCP memory_search (hybrid retrieve) + memory_feedback + PPR graph checks
    for r in 141..=180u64 {
        let t0 = Instant::now();
        if r % 2 == 1 {
            let body = mcp_call(
                &client,
                &mcp_url,
                r,
                "memory_search",
                json!({
                    "query": "502 nginx postgres",
                    "entityRefs": ["ssh:host-1"],
                    "budgetBytes": 8192,
                    "limit": 8
                }),
            )
            .await;
            let used = body
                .pointer("/result/structuredContent/usedBytes")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            assert!(used <= 8192, "budget exceeded on round {r}: {used}");
        } else {
            let target_id = created_ids[(r as usize) % created_ids.len()].clone();
            let outcome = match r % 3 {
                0 => "verified",
                1 => "helped",
                _ => "injected",
            };
            mcp_call(
                &client,
                &mcp_url,
                r,
                "memory_feedback",
                json!({ "id": target_id, "outcome": outcome }),
            )
            .await;
        }
        latencies_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }

    // Rounds 181-200: External Obsidian .md file edits + MCP memory_vault_sync + search recall
    let vault_dir = rt_state.memory_store.vault_dir();
    fs::create_dir_all(vault_dir.join("playbooks")).unwrap();
    for r in 181..=200u64 {
        let t0 = Instant::now();
        if r <= 190 {
            let note_path = vault_dir.join(format!("playbooks/obsidian-handwritten-{r}.md"));
            fs::write(
                &note_path,
                format!("# Obsidian Hand Note {r}\n\nManual SRE checklist token_{r} referencing [[ssh:host-1]].\n"),
            )
            .unwrap();
            mcp_call(
                &client,
                &mcp_url,
                r,
                "memory_vault_sync",
                json!({ "includeEntities": false }),
            )
            .await;
        } else {
            let target = r - 10;
            let body = mcp_call(
                &client,
                &mcp_url,
                r,
                "memory_search",
                json!({ "query": format!("token_{target}"), "budgetBytes": 8192, "limit": 5 }),
            )
            .await;
            let text = body
                .pointer("/result/content/0/text")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            assert!(
                text.contains(&format!("token_{target}")),
                "hand-written Obsidian note token_{target} not recalled in round {r}: {text}"
            );
        }
        latencies_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }

    // Assert zero plaintext secrets leaked into ANY Markdown file in vault/
    let mut md_files = Vec::new();
    walk_md_files(&vault_dir, &mut md_files);
    assert!(md_files.len() >= 60, "expected >= 60 vault md files, got {}", md_files.len());
    for md in &md_files {
        let content = fs::read_to_string(md).unwrap();
        assert!(!content.contains("SshDecoyPass_"), "SSH password leaked in {:?}", md);
        assert!(!content.contains("DbDecoyPass_"), "DB password leaked in {:?}", md);
        assert!(!content.contains("EvolveSecret"), "DB URL password leaked in {:?}", md);
        assert!(!content.contains("sk-live-secret1234567890"), "API key leaked in {:?}", md);
    }

    // Verify graph edges and stats
    let stats: Value = client
        .get(format!("{rt_url}/v1/memory/stats"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let total_entries = stats.get("totalEntries").and_then(|v| v.as_u64()).unwrap_or(0);
    let edge_count = stats.get("edgeCount").and_then(|v| v.as_u64()).unwrap_or(0);
    assert!(edge_count >= 25, "expected >= 25 wikilink/supersedes edges, got {edge_count}");

    latencies_ms.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let avg = latencies_ms.iter().sum::<f64>() / latencies_ms.len() as f64;
    let p95 = latencies_ms[(latencies_ms.len() * 95) / 100];
    let total_ms = t_total.elapsed().as_millis();
    eprintln!(
        "[200-ROUND E2E PASS] rounds=200 total={total_ms}ms avg={avg:.2}ms p95={p95:.2}ms entries={total_entries} vault_files={} edges={edge_count} dlp_redactions={total_dlp_redactions}",
        md_files.len()
    );

    let _ = fs::remove_dir_all(&tmp_dir);
}
