use super::*;

    fn temp_db(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "mateone-memory-sqlite-test-{name}-{}",
            Uuid::new_v4().simple()
        ));
        let _ = fs::create_dir_all(&dir);
        dir.join("memory.db")
    }

    #[test]
    fn opens_wal_and_fts5_and_persists_across_reopen() {
        let path = temp_db("persist");
        {
            let store = SqliteMemoryStore::open_at(&path).expect("open sqlite memory");
            let created = store
                .create_memory(CreateMemoryInput {
                    scope: Some("project".into()),
                    scope_id: Some("mateone".into()),
                    category: Some("project_rule".into()),
                    title: "Rust SQLite WAL Convention".into(),
                    content: "Store local long-term memory in SQLite with FTS5 and WAL enabled.".into(),
                    tags: Some(vec!["rust".into(), "sqlite".into()]),
                    importance: Some(9),
                    pinned: Some(true),
                    ..Default::default()
                })
                .expect("create memory");
            assert!(created.entry.pinned);
            assert_eq!(created.entry.importance, 9);

            let stats = store.stats().expect("stats");
            assert_eq!(stats.engine, "sqlite-fts5-wal-ppr");
            assert_eq!(stats.journal_mode, "WAL");
            assert!(stats.fts_enabled);
            assert_eq!(stats.total_entries, 1);
            assert!(stats.vault_dir.ends_with("vault"));
        }

        let reopened = SqliteMemoryStore::open_at(&path).expect("reopen");
        let list = reopened
            .list_memories(Some("project"), None, None, None)
            .expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].title, "Rust SQLite WAL Convention");
        assert_eq!(list[0].tags, vec!["rust", "sqlite"]);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn crud_and_optimistic_concurrency_conflict() {
        let path = temp_db("conflict");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        let created = store
            .create_memory(CreateMemoryInput {
                scope: Some("user".into()),
                title: "Preferred Language".into(),
                content: "Respond concisely in Chinese unless code or symbols require English.".into(),
                importance: Some(8),
                ..Default::default()
            })
            .expect("create");

        let stale_ts = created.entry.updated_at - 10;
        let err = store
            .update_memory(
                &created.entry.id,
                UpdateMemoryInput {
                    title: Some("Updated".into()),
                    expected_updated_at: Some(stale_ts),
                    ..Default::default()
                },
            )
            .expect_err("should fail conflict");
        assert!(matches!(err, MemoryOpError::Conflict(_)));

        let updated = store
            .update_memory(
                &created.entry.id,
                UpdateMemoryInput {
                    title: Some("Response Language Rule".into()),
                    expected_updated_at: Some(created.entry.updated_at),
                    pinned: Some(true),
                    ..Default::default()
                },
            )
            .expect("update succeeds");
        assert_eq!(updated.title, "Response Language Rule");
        assert!(updated.pinned);
        assert!(store.delete_memory(&created.entry.id).expect("delete"));
        assert_eq!(
            store
                .list_memories(None, None, None, None)
                .expect("empty")
                .len(),
            0
        );
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn fts5_english_and_cjk_chinese_search_with_snippets() {
        let path = temp_db("search");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        store
            .create_memory(CreateMemoryInput {
                scope: Some("project".into()),
                title: "SQLite FTS5 Search Design".into(),
                content: "Always use WAL mode and porter unicode61 tokenizer for local search.".into(),
                importance: Some(8),
                ..Default::default()
            })
            .expect("create en");
        store
            .create_memory(CreateMemoryInput {
                scope: Some("user".into()),
                title: "回复风格偏好".into(),
                content: "回复一律使用简洁中文，保持代码文件路径可点击。".into(),
                importance: Some(9),
                ..Default::default()
            })
            .expect("create zh");

        let en_hits = store
            .search_memories("tokenizer", Some("project"), None, 10)
            .expect("en search");
        assert_eq!(en_hits.len(), 1);
        assert_eq!(en_hits[0].match_type, "fts5");
        assert!(en_hits[0].snippet.contains("<mark>"));
        assert_eq!(en_hits[0].entry.access_count, 1);

        let zh_hits = store
            .search_memories("简洁中文", Some("user"), None, 10)
            .expect("zh search");
        assert_eq!(zh_hits.len(), 1);
        assert!(zh_hits[0].snippet.contains("<mark>简洁中文</mark>"));
        assert_eq!(zh_hits[0].entry.access_count, 1);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn derived_index_budget_and_saved_recently() {
        let path = temp_db("index");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        store
            .create_memory(CreateMemoryInput {
                scope: Some("user".into()),
                category: Some("user_profile".into()),
                title: "User Role".into(),
                content: "Systems architect working across Rust and Java.".into(),
                ..Default::default()
            })
            .expect("first");
        let second = store
            .create_memory(CreateMemoryInput {
                scope: Some("user".into()),
                category: Some("preference".into()),
                title: "Concise Code Diffs".into(),
                content: "Prefer small focused diffs with clear unit tests.".into(),
                ..Default::default()
            })
            .expect("second");
        assert_eq!(second.saved_recently.len(), 1);
        assert_eq!(second.saved_recently[0].title, "User Role");

        let idx = store.build_index_snapshot(None).expect("snapshot");
        assert!(idx.markdown.contains("## About You"));
        assert!(idx.markdown.contains("Concise Code Diffs"));
        assert_eq!(idx.status, "ok");

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn consolidate_dedup_and_markdown_roundtrip() {
        let path = temp_db("consolidate");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        store
            .create_memory(CreateMemoryInput {
                scope: Some("project".into()),
                title: "API Envelope".into(),
                content: "All Java REST responses wrap payloads in ApiResponse.".into(),
                tags: Some(vec!["java".into()]),
                importance: Some(6),
                ..Default::default()
            })
            .expect("m1");
        store
            .create_memory(CreateMemoryInput {
                scope: Some("project".into()),
                title: "API Envelope".into(),
                content: "All Java REST responses wrap payloads in ApiResponse.".into(),
                tags: Some(vec!["rest".into()]),
                importance: Some(9),
                ..Default::default()
            })
            .expect("m2");

        let res = store
            .consolidate_memories(Some("project"), None)
            .expect("consolidate");
        assert_eq!(res.scanned, 2);
        assert_eq!(res.merged_removed, 1);
        assert_eq!(res.remaining, 1);

        let tag_hits = store
            .search_memories("java", Some("project"), None, 10)
            .expect("merged tag searchable via FTS5");
        assert_eq!(tag_hits.len(), 1);
        assert_eq!(tag_hits[0].entry.importance, 9);

        let exported = store.export_markdown(Some("project")).expect("export");
        assert!(exported.contains("## [project] API Envelope"));
        assert!(exported.contains("importance: 9"));

        let imported = store
            .import_markdown(Some("user"), None, &exported)
            .expect("import");
        assert_eq!(imported.len(), 1);
        assert_eq!(imported[0].tags, vec!["rest", "java"]);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn memory_edges_and_cascade_delete() {
        let path = temp_db("edges");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        let a = store
            .create_memory(CreateMemoryInput {
                title: "Rule A".into(),
                content: "First rule.".into(),
                ..Default::default()
            })
            .expect("a");
        let b = store
            .create_memory(CreateMemoryInput {
                title: "Rule B".into(),
                content: "Supersedes rule A with stronger invariant.".into(),
                ..Default::default()
            })
            .expect("b");

        let edge = store
            .create_edge(LinkMemoryInput {
                source_id: b.entry.id.clone(),
                target_id: a.entry.id.clone(),
                relation: Some("supersedes".into()),
                weight: Some(0.95),
            })
            .expect("link");
        assert_eq!(edge.relation, "supersedes");
        assert_eq!(store.list_edges(None).expect("edges").len(), 1);

        store.delete_memory(&a.entry.id).expect("delete target");
        assert_eq!(store.list_edges(None).expect("cascade deleted").len(), 0);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn organization_scope_promote_sync_and_index_injection() {
        let path = temp_db("org-brain");
        let store = SqliteMemoryStore::open_at(&path).expect("open");

        let team_mem = store
            .create_memory(CreateMemoryInput {
                scope: Some("team".into()),
                title: "Team Coding Style".into(),
                content: "Always run clippy with -D warnings before push.".into(),
                ..Default::default()
            })
            .expect("create team alias");
        assert_eq!(team_mem.entry.scope, "organization");

        let local = store
            .create_memory(CreateMemoryInput {
                scope: Some("project".into()),
                title: "DLP Policy Rule".into(),
                content: "Never send raw API keys to public cloud endpoints.".into(),
                ..Default::default()
            })
            .expect("create project");
        let p1 = store
            .promote_to_organization(&local.entry.id, Some("acme-org"))
            .expect("promote 1");
        let p2 = store
            .promote_to_organization(&local.entry.id, Some("acme-org"))
            .expect("promote idempotent");
        assert_eq!(p1.id, p2.id);
        assert_eq!(p1.scope, "organization");
        assert!(p1.tags.iter().any(|t| t == "shared-org"));

        let batch = vec![
            CreateMemoryInput {
                scope: Some("organization".into()),
                scope_id: Some("acme-org".into()),
                title: "Incident Runbook".into(),
                content: "Triage P1 alerts in isolated worktree before drafting hotfix PR.".into(),
                ..Default::default()
            },
            CreateMemoryInput {
                scope: Some("organization".into()),
                scope_id: Some("acme-org".into()),
                title: "Incident Runbook".into(),
                content: "Triage P1 alerts in isolated worktree before drafting hotfix PR.".into(),
                ..Default::default()
            },
        ];
        let s1 = store.sync_organization_memories(&batch).expect("sync 1");
        let s2 = store.sync_organization_memories(&batch).expect("sync 2");
        assert_eq!(s1.imported, 1);
        assert_eq!(s1.skipped_existing, 1);
        assert_eq!(s2.imported, 0);
        assert_eq!(s2.skipped_existing, 2);
        assert_eq!(s2.total_org, 3);

        let idx = store.build_index_snapshot(None).expect("index snapshot");
        assert!(idx.markdown.contains("## Organization Shared Brain"));
        assert!(idx.markdown.contains("DLP Policy Rule"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn vault_dlp_redacts_secrets_and_syncs_wikilinks() {
        let path = temp_db("vault-dlp");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        let db_node = store
            .create_memory(CreateMemoryInput {
                entity_type: Some("database".into()),
                entity_ref: Some("db:prod-pg".into()),
                title: "Prod PG".into(),
                content: "Core PostgreSQL billing database. URL postgres://admin:Sup3rS3cret!@10.0.0.5:5432/app".into(),
                tags: Some(vec!["postgres".into()]),
                ..Default::default()
            })
            .expect("create db node");

        let ssh_node = store
            .create_memory(CreateMemoryInput {
                entity_type: Some("ssh_host".into()),
                entity_ref: Some("ssh:prod-api-01".into()),
                title: "Prod API 01".into(),
                content: "Gateway node connecting to [[db:prod-pg]].\nexport API_KEY=sk-live-1234567890abcdef123456\n-----BEGIN OPENSSH PRIVATE KEY-----\nAAAAb3BlbnNzaC1rZXk=\n-----END OPENSSH PRIVATE KEY-----".into(),
                ..Default::default()
            })
            .expect("create ssh node");

        let md_path = store.vault_dir().join(&ssh_node.entry.vault_path);
        assert!(md_path.is_file());
        let raw_md = fs::read_to_string(&md_path).expect("read vault md");
        assert!(!raw_md.contains("sk-live-1234567890abcdef123456"));
        assert!(!raw_md.contains("OPENSSH PRIVATE KEY"));
        assert!(raw_md.contains("[REDACTED_TOKEN]"));
        assert!(raw_md.contains("[REDACTED_PRIVATE_KEY]"));

        let db_md = fs::read_to_string(store.vault_dir().join(&db_node.entry.vault_path)).expect("read db md");
        assert!(!db_md.contains("Sup3rS3cret!"));
        assert!(db_md.contains("[REDACTED_PASSWORD]"));

        let report = store.sync_vault().expect("sync vault");
        assert!(report.vault_dir.ends_with("vault"));
        let graph = store.get_vault_graph(Some(&ssh_node.entry.id)).expect("graph");
        assert_eq!(graph.nodes.len(), 2);
        assert!(graph.edges.iter().any(|e| e.source_id == ssh_node.entry.id && e.target_id == db_node.entry.id));

        let _ = fs::remove_dir_all(store.vault_dir());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn vault_imports_handwritten_obsidian_markdown() {
        let path = temp_db("vault-import");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        let vault_dir = store.vault_dir();
        fs::create_dir_all(vault_dir.join("playbooks")).expect("mkdir");
        fs::write(
            vault_dir.join("playbooks/nginx-502.md"),
            "# Nginx 502 Triage\n\nCheck upstream timeout with nginx -t && nginx -s reload.\n",
        )
        .expect("write md");

        let report = store.sync_vault().expect("sync");
        assert_eq!(report.imported_files, 1);
        let list = store.list_memories(None, None, None, None).expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].entity_type, "runbook");
        assert_eq!(list[0].title, "Nginx 502 Triage");

        let _ = fs::remove_dir_all(&vault_dir);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn smart_evolution_auto_evolves_low_risk_and_queues_high_risk() {
        let path = temp_db("vault-evolve");
        let store = SqliteMemoryStore::open_at(&path).expect("open");

        let c1 = store
            .evolve_entity_memory(EvolveEntityInput {
                entity_type: "ssh_host".into(),
                entity_ref: "ssh:h1".into(),
                title: "Web 01".into(),
                content: "Host 10.0.0.1 port 22.\n\n## 人工沉淀与踩坑笔记\nNever reboot at peak.".into(),
                risk_level: Some("low".into()),
                ..Default::default()
            })
            .expect("create");
        assert_eq!(c1.action, "created");

        let mut updates = BTreeMap::new();
        updates.insert("port".into(), "2222".into());
        let c2 = store
            .evolve_entity_memory(EvolveEntityInput {
                entity_type: "ssh_host".into(),
                entity_ref: "ssh:h1".into(),
                title: "Web 01".into(),
                content: "Host 10.0.0.1 port 2222.".into(),
                risk_level: Some("low".into()),
                low_risk_updates: updates,
                ..Default::default()
            })
            .expect("auto evolve low risk");
        assert_eq!(c2.action, "auto_evolved");
        assert!(c2.entry.content.contains("Never reboot at peak."));
        assert!(c2.entry.content.contains("port=2222"));

        let c3 = store
            .evolve_entity_memory(EvolveEntityInput {
                entity_type: "ssh_host".into(),
                entity_ref: "ssh:h1".into(),
                title: "Web 01 Role Change".into(),
                content: "Decommission nginx and move to database role.".into(),
                risk_level: Some("high".into()),
                ..Default::default()
            })
            .expect("queue high risk");
        assert_eq!(c3.action, "queued_review");
        assert_eq!(c3.entry.status, "pending_review");
        assert!(c3.entry.vault_path.starts_with("inbox/"));

        let merged = store
            .resolve_evolution(&c3.entry.id, "approve")
            .expect("approve");
        assert_eq!(merged.id, c1.entry.id);
        assert!(merged.content.contains("supersedes"));
        let cand_after = store.get_memory(&c3.entry.id).expect("get cand").unwrap();
        assert_eq!(cand_after.status, "superseded");

        let _ = fs::remove_dir_all(store.vault_dir());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn hybrid_retrieve_ppr_feedback_and_budget_packer() {
        let path = temp_db("vault-retrieve");
        let store = SqliteMemoryStore::open_at(&path).expect("open");
        let a = store
            .create_memory(CreateMemoryInput {
                entity_type: Some("ssh_host".into()),
                entity_ref: Some("ssh:api-01".into()),
                title: "API Gateway 01".into(),
                content: "Nginx gateway serving HTTP 502 errors, connected to [[db:pg-main]].".into(),
                ..Default::default()
            })
            .expect("a");
        let b = store
            .create_memory(CreateMemoryInput {
                entity_type: Some("database".into()),
                entity_ref: Some("db:pg-main".into()),
                title: "PG Main".into(),
                content: "PostgreSQL max_connections=200. Billing fields use usd_micros.".into(),
                ..Default::default()
            })
            .expect("b");
        let _ = store.sync_vault().expect("sync links");

        let fb = store.record_feedback(&b.entry.id, "verified").expect("verify");
        assert_eq!(fb.verified_count, 1);
        assert_eq!(fb.helped_count, 1);

        let res = store
            .hybrid_retrieve(HybridRetrieveInput {
                query: "502".into(),
                seed_ids: vec![a.entry.id.clone()],
                budget_bytes: Some(4096),
                mmr_lambda: Some(0.7),
                limit: Some(10),
                ..Default::default()
            })
            .expect("retrieve");
        assert_eq!(res.hits.len(), 2);
        assert!(res.used_bytes <= 4096);
        assert!(res.packed_l1_count >= 1);
        assert!(res.context_markdown.contains("L1 Relevant Vault Knowledge"));
        assert!(res.hits.iter().any(|h| h.entry.id == b.entry.id && h.ppr_score > 0.0));

        let _ = fs::remove_dir_all(store.vault_dir());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn perf_benchmark_500_notes_ppr_hybrid_retrieve_and_incremental_sync() {
        use std::time::Instant;

        let path = temp_db("perf-500");
        let store = SqliteMemoryStore::open_at(&path).expect("open");

        let t_seed = Instant::now();
        let mut seed_id = String::new();
        for i in 0..500 {
            let etype = match i % 5 {
                0 => "ssh_host",
                1 => "database",
                2 => "repo_module",
                3 => "runbook",
                _ => "incident",
            };
            let next_a = (i + 1) % 500;
            let next_b = (i + 7) % 500;
            let created = store
                .create_memory(CreateMemoryInput {
                    entity_type: Some(etype.into()),
                    entity_ref: Some(format!("ent:{i}")),
                    title: format!("Node {i} {etype} service archive"),
                    content: format!(
                        "Diagnostics for node {i}: HTTP 502 upstream timeout, postgres max_connections=200, nginx reload. Links: [[ent:{next_a}]] [[ent:{next_b}]]."
                    ),
                    tags: Some(vec![etype.into(), "perf".into()]),
                    importance: Some(((i % 5) + 5) as i32),
                    ..Default::default()
                })
                .expect("seed note");
            if i == 0 {
                seed_id = created.entry.id;
            }
        }
        let seed_ms = t_seed.elapsed().as_millis();

        let t_sync1 = Instant::now();
        let r1 = store.sync_vault().expect("initial sync");
        let sync1_ms = t_sync1.elapsed().as_millis();

        let t_sync2 = Instant::now();
        let r2 = store.sync_vault().expect("incremental sync");
        let sync2_ms = t_sync2.elapsed().as_millis();
        assert_eq!(r2.updated_from_vault, 0);
        assert_eq!(r2.imported_files, 0);

        let t_graph = Instant::now();
        let graph = store.get_vault_graph(Some(&seed_id)).expect("graph");
        let graph_ms = t_graph.elapsed().as_millis();
        assert_eq!(graph.nodes.len(), 500);

        let t_ret = Instant::now();
        let ret = store
            .hybrid_retrieve(HybridRetrieveInput {
                query: "502 postgres timeout".into(),
                seed_ids: vec![seed_id],
                budget_bytes: Some(8192),
                mmr_lambda: Some(0.70),
                limit: Some(12),
                ..Default::default()
            })
            .expect("retrieve");
        let ret_ms = t_ret.elapsed().as_millis();
        assert!(ret.used_bytes <= 8192);
        assert!(!ret.hits.is_empty());

        eprintln!(
            "[PERF 500 notes] seed={seed_ms}ms sync1={sync1_ms}ms (links={}) sync2_inc={sync2_ms}ms graph_ppr={graph_ms}ms (edges={}) hybrid_retrieve={ret_ms}ms",
            r1.wikilinks_synced,
            graph.edges.len(),
        );
        // Relaxed upper bound for debug build; release mode is typically <10ms
        assert!(ret_ms < 500, "hybrid_retrieve too slow: {ret_ms}ms");
        assert!(graph_ms < 500, "get_vault_graph too slow: {graph_ms}ms");

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }
