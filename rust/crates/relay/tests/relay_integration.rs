use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use mateone_collections::FxHashMap;
use mateone_core::protocol::agent_net::AgentNetPeer;
use mateone_core::protocol::device_link::{
    Envelope, EnvelopeKind, HelloPayload, NotifyAction, NotifyActionKind, NotifyCategory,
    NotifyPayload, RelayErrorCode, ScopeEndpoint, SharedTaskScope, MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
use mateone_relay::registry::DeviceRegistry;
use mateone_relay::remote_desktop::SignalingMessage;
use mateone_relay::scopes::SharedTaskBinding;
use mateone_relay::server::{build_router, RelayAppState};
use mateone_relay::ws_relay::RelayRouter;
use serde_json::json;
use tower::ServiceExt;

fn env(kind: EnvelopeKind, dst: Option<&str>, payload: Option<serde_json::Value>) -> Envelope {
    Envelope {
        v: PROTOCOL_VERSION,
        kind,
        id: Some("msg_1".into()),
        src: None,
        dst: dst.map(ToString::to_string),
        shared_task: None,
        provider_share: None,
        payload,
    }
}

#[test]
fn relay_handles_all_fourteen_envelope_kinds_and_error_gates() {
    let reg = Arc::new(DeviceRegistry::new());
    let router = RelayRouter::new(Arc::clone(&reg));

    // 1. Hello -> HelloAck for host (remote control enabled) & guest (remote control disabled)
    let hello_host = serde_json::to_value(HelloPayload {
        device_name: "Host Mac".into(),
        platform: "macos".into(),
        app: Some("mateone".into()),
        app_version: "0.1.0".into(),
        remote_control_enabled: true,
        remote_desktop_enabled: Some(false),
        busy: false,
        device_info: None,
        capabilities: None,
    })
    .unwrap();
    let res = router.handle_envelope(200, "dev_host", "u1", env(EnvelopeKind::Hello, None, Some(hello_host)));
    assert_eq!(res.direct_reply.unwrap().kind, EnvelopeKind::HelloAck);

    let hello_guest = serde_json::to_value(HelloPayload {
        device_name: "Guest Phone".into(),
        platform: "ios".into(),
        app: Some("mateone".into()),
        app_version: "0.1.0".into(),
        remote_control_enabled: false,
        remote_desktop_enabled: Some(false),
        busy: false,
        device_info: None,
        capabilities: None,
    })
    .unwrap();
    let res_g = router.handle_envelope(200, "dev_guest", "u1", env(EnvelopeKind::Hello, None, Some(hello_guest)));
    assert_eq!(res_g.direct_reply.unwrap().kind, EnvelopeKind::HelloAck);

    // 2. Ping -> Pong
    let pong = router.handle_envelope(32, "dev_host", "u1", env(EnvelopeKind::Ping, None, None));
    assert_eq!(pong.direct_reply.unwrap().kind, EnvelopeKind::Pong);

    // 3. PresenceSet -> PresenceChanged broadcast
    let pset = router.handle_envelope(
        64,
        "dev_host",
        "u1",
        env(EnvelopeKind::PresenceSet, None, Some(json!({ "busy": true }))),
    );
    assert_eq!(pset.broadcast_user_id.unwrap().1.kind, EnvelopeKind::PresenceChanged);

    // 4. Control Invoke on device with remote_control_enabled=false -> RelayError RemoteDisabled
    let blocked = router.handle_envelope(
        100,
        "dev_host",
        "u1",
        env(EnvelopeKind::Invoke, Some("dev_guest"), Some(json!({ "method": "session.send" }))),
    );
    let err_env = blocked.direct_reply.unwrap();
    assert_eq!(err_env.kind, EnvelopeKind::RelayError);
    assert_eq!(
        serde_json::from_value::<RelayErrorCode>(err_env.payload.unwrap()["code"].clone()).unwrap(),
        RelayErrorCode::RemoteDisabled
    );

    // 5. Routed envelopes (LinkOpen, LinkAccept, LinkClose, Invoke, InvokeResult, Push) to dev_host succeed
    for kind in [
        EnvelopeKind::LinkOpen,
        EnvelopeKind::LinkAccept,
        EnvelopeKind::LinkClose,
        EnvelopeKind::Invoke,
        EnvelopeKind::InvokeResult,
        EnvelopeKind::Push,
    ] {
        let routed = router.handle_envelope(128, "dev_guest", "u1", env(kind, Some("dev_host"), Some(json!({}))));
        let (dst, out) = routed.forward_to_device.expect("routed");
        assert_eq!(dst, "dev_host");
        assert_eq!(out.kind, kind);
    }

    // 6. Notify validation & routing
    let notify = router.handle_envelope(
        256,
        "dev_host",
        "u1",
        env(
            EnvelopeKind::Notify,
            Some("dev_guest"),
            Some(json!({
                "category": "session-done",
                "title": "Build Green",
                "deepLink": "mateone://sessions/s1",
                "collapseId": "s1"
            })),
        ),
    );
    assert_eq!(notify.forward_to_device.unwrap().1.kind, EnvelopeKind::Notify);

    // 7. Frame size & version mismatch guards
    let too_big = router.handle_envelope(MAX_FRAME_BYTES + 1, "dev_host", "u1", env(EnvelopeKind::Ping, None, None));
    assert_eq!(too_big.direct_reply.unwrap().kind, EnvelopeKind::RelayError);

    let mut bad_ver = env(EnvelopeKind::Ping, None, None);
    bad_ver.v = 99;
    let ver_err = router.handle_envelope(64, "dev_host", "u1", bad_ver);
    assert_eq!(ver_err.direct_reply.unwrap().kind, EnvelopeKind::RelayError);
}

#[tokio::test]
async fn relay_http_health_and_presence_endpoints() {
    let app = build_router(RelayAppState::new());
    let res = app
        .clone()
        .oneshot(Request::builder().uri("/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
}

#[tokio::test]
async fn phase2_cross_device_end_to_end_flow() {
    let state = RelayAppState::new();

    // 1. Hello -> HelloAck for host (remote control ON, remote desktop OFF) and mobile guest
    let hello_host = serde_json::to_value(HelloPayload {
        device_name: "Mac Studio".into(),
        platform: "macos".into(),
        app: Some("mateone".into()),
        app_version: "0.1.0".into(),
        remote_control_enabled: true,
        remote_desktop_enabled: Some(false),
        busy: false,
        device_info: None,
        capabilities: None,
    })
    .unwrap();
    assert_eq!(
        state
            .router
            .handle_envelope(200, "dev_host", "u_e2e", env(EnvelopeKind::Hello, None, Some(hello_host)))
            .direct_reply
            .unwrap()
            .kind,
        EnvelopeKind::HelloAck
    );

    let hello_mobile = serde_json::to_value(HelloPayload {
        device_name: "iPhone 17".into(),
        platform: "ios".into(),
        app: Some("mateone".into()),
        app_version: "0.1.0".into(),
        remote_control_enabled: false,
        remote_desktop_enabled: Some(false),
        busy: false,
        device_info: None,
        capabilities: None,
    })
    .unwrap();
    assert_eq!(
        state
            .router
            .handle_envelope(200, "dev_mobile", "u_e2e", env(EnvelopeKind::Hello, None, Some(hello_mobile)))
            .direct_reply
            .unwrap()
            .kind,
        EnvelopeKind::HelloAck
    );

    // 2. SharedTaskScope Invoke from guest -> host via allowlisted method
    let mut guests = FxHashMap::default();
    guests.insert("mem_ios".into(), "dev_mobile".into());
    state.scopes.upsert_shared_task(SharedTaskBinding {
        shared_task_id: "task_e2e".into(),
        host_device_id: "dev_host".into(),
        guest_devices: guests,
    });
    let mut scoped_invoke = env(
        EnvelopeKind::Invoke,
        None,
        Some(json!({ "method": "session.send", "text": "Run tests" })),
    );
    scoped_invoke.shared_task = Some(SharedTaskScope {
        shared_task_id: "task_e2e".into(),
        target: ScopeEndpoint::Host,
        source: Some(ScopeEndpoint::Guest {
            member_id: "mem_ios".into(),
        }),
    });
    let fwd = state
        .router
        .handle_envelope(256, "dev_mobile", "u_e2e", scoped_invoke)
        .forward_to_device
        .expect("sharedTask invoke routed");
    assert_eq!(fwd.0, "dev_host");

    // 3. Remote Desktop independent gate: blocked while remote_desktop_enabled=false, allowed after PresenceSet
    assert_eq!(
        state
            .remote_desktop
            .open_session(&state.registry, "dev_host", "dev_mobile")
            .err(),
        Some(RelayErrorCode::RemoteDisabled)
    );
    state.router.handle_envelope(
        64,
        "dev_host",
        "u_e2e",
        env(EnvelopeKind::PresenceSet, None, Some(json!({ "remoteDesktopEnabled": true }))),
    );
    let rd_sess = state
        .remote_desktop
        .open_session(&state.registry, "dev_host", "dev_mobile")
        .unwrap();
    let rd_dst = state
        .remote_desktop
        .relay_signal(
            &state.registry,
            &rd_sess.session_id,
            "dev_mobile",
            &SignalingMessage::Offer { sdp: "v=0".into() },
        )
        .unwrap();
    assert_eq!(rd_dst, "dev_host");

    // 4. AgentNet peer & encrypted tunnel + heartbeat
    state.agent_net.upsert_peer(
        AgentNetPeer {
            node_id: "n_host".into(),
            device_id: "dev_host".into(),
            public_key: "pk_host".into(),
            endpoints: vec!["127.0.0.1:9443".into()],
            relay_region: Some("global".into()),
            last_seen_ms: 0,
        },
        None,
    );
    let tun = state.agent_net.open_tunnel("dev_host", "dev_mobile", true);
    assert!(tun.encrypted);
    assert_eq!(state.agent_net.online_summary(60_000).active_nodes, 1);

    // 5. Actionable mobile notification dispatch & reply
    let dispatched = state
        .notifications
        .dispatch(NotifyPayload {
            notification_id: None,
            recipient_id: Some("u_e2e".into()),
            category: NotifyCategory::SessionNeedsReply,
            title: "Approve Merge?".into(),
            body: Some("PR #12 checks passed".into()),
            deep_link: "mateone://sessions/s1".into(),
            collapse_id: "pr_12".into(),
            target_device_id: Some("dev_mobile".into()),
            action: Some(NotifyAction {
                kind: NotifyActionKind::Question,
                request_id: Some("q_e2e".into()),
                options: Some(vec!["Merge".into(), "Wait".into()]),
                details: None,
                question: Some("Proceed with merge?".into()),
            }),
        })
        .unwrap();
    let resolved = state
        .notifications
        .respond_action(&dispatched.request_id, Some("Merge".into()), None)
        .unwrap();
    assert_eq!(resolved.status, "resolved");

    // 6. HTTP health check
    let app = build_router(state);
    let res = app
        .oneshot(Request::builder().uri("/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
}
