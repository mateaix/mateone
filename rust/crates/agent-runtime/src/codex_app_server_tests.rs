    use super::*;

    #[test]
    fn translates_codex_app_server_streaming_notifications_without_duplicating_completed_message() {
        let mut st = CodexTurnTrackState::default();

        let ev1 = translate_codex_app_server_notification(
            "thread/started",
            &json!({ "thread": { "id": "th_01" } }),
            &mut st,
        );
        assert!(ev1.is_empty());
        assert_eq!(st.external_session_id.as_deref(), Some("th_01"));

        let ev_think = translate_codex_app_server_notification(
            "item/reasoning/summaryTextDelta",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "itemId": "rs_1", "delta": "Checking cwd...", "summaryIndex": 0 }),
            &mut st,
        );
        assert_eq!(
            ev_think,
            vec![CliStreamEvent::Thinking {
                delta: "Checking cwd...".into()
            }]
        );

        let ev_tool_start = translate_codex_app_server_notification(
            "item/started",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "cmd_1", "type": "commandExecution", "command": "ls -la" } }),
            &mut st,
        );
        assert!(matches!(
            ev_tool_start.first(),
            Some(CliStreamEvent::ToolCall { tool_name, .. }) if tool_name == "ls -la"
        ));

        let ev_tool_end = translate_codex_app_server_notification(
            "item/completed",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "cmd_1", "type": "commandExecution", "command": "ls -la", "exitCode": 0, "aggregatedOutput": "ok" } }),
            &mut st,
        );
        assert!(matches!(
            ev_tool_end.first(),
            Some(CliStreamEvent::ToolResult { is_error: false, .. })
        ));

        let d1 = translate_codex_app_server_notification(
            "item/agentMessage/delta",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "itemId": "msg_1", "delta": "Hello " }),
            &mut st,
        );
        let d2 = translate_codex_app_server_notification(
            "item/agentMessage/delta",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "itemId": "msg_1", "delta": "world" }),
            &mut st,
        );
        assert_eq!(
            d1,
            vec![CliStreamEvent::Delta {
                delta: "Hello ".into()
            }]
        );
        assert_eq!(
            d2,
            vec![CliStreamEvent::Delta {
                delta: "world".into()
            }]
        );

        // Trailing item/completed for msg_1 must NOT duplicate "Hello world"
        let dup = translate_codex_app_server_notification(
            "item/completed",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "msg_1", "type": "agentMessage", "text": "Hello world" } }),
            &mut st,
        );
        assert!(dup.is_empty());

        // Non-streamed item msg_2 SHOULD still emit its completed text as fallback
        let fallback = translate_codex_app_server_notification(
            "item/completed",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "item": { "id": "msg_2", "type": "agentMessage", "text": "Fallback" } }),
            &mut st,
        );
        assert_eq!(
            fallback,
            vec![CliStreamEvent::Delta {
                delta: "Fallback".into()
            }]
        );

        translate_codex_app_server_notification(
            "thread/tokenUsage/updated",
            &json!({ "threadId": "th_01", "turnId": "tu_1", "tokenUsage": { "last": { "inputTokens": 120, "outputTokens": 45 }, "total": { "inputTokens": 240, "outputTokens": 90 } } }),
            &mut st,
        );
        assert_eq!(st.input_tokens, 120);
        assert_eq!(st.output_tokens, 45);

        translate_codex_app_server_notification(
            "turn/completed",
            &json!({ "threadId": "th_01", "turn": { "id": "tu_1", "status": "completed" } }),
            &mut st,
        );
        assert!(st.turn_completed);
        assert!(st.turn_error.is_none());
    }

    #[test]
    fn tracks_delivered_developer_instructions_per_thread() {
        let pool = CodexAppServerPool::new();
        assert!(pool.should_send_instructions("th_a", "Role v1"));
        pool.record_delivered_instructions("th_a", "Role v1");
        assert!(!pool.should_send_instructions("th_a", "Role v1"));
        assert!(pool.should_send_instructions("th_a", "Role v2"));
        assert!(pool.should_send_instructions("th_b", "Role v1"));
        pool.record_delivered_instructions("th_a", "Role v2");
        assert!(!pool.should_send_instructions("th_a", "Role v2"));
    }
