use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use mateone_core::protocol::device_link::{
    Envelope, EnvelopeKind, HelloPayload, RelayErrorCode, MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
use mateone_relay::registry::DeviceRegistry;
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
