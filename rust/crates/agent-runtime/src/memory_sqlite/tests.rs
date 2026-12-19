use super::*;

    fn temp_db(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "mateone-memory-sqlite-test-{name}-{}.db",
            Uuid::new_v4().simple()
        ))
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
            assert_eq!(stats.engine, "sqlite-fts5-wal");
            assert_eq!(stats.journal_mode, "WAL");
            assert!(stats.fts_enabled);
            assert_eq!(stats.total_entries, 1);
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
