use base64::Engine;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImPlatformDescriptor {
    pub platform: &'static str,
    pub max_message_chars: usize,
    pub adapter_registered: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImConnectionTestResult {
    pub ok: bool,
    pub mode: String,
    pub detail: String,
}

#[derive(Debug, Clone)]
pub struct ImDeliveryResult {
    pub delivered: bool,
    pub external_message_id: String,
    pub status: String,
}

pub fn supported_im_platforms() -> Vec<ImPlatformDescriptor> {
    vec![
        ImPlatformDescriptor { platform: "feishu", max_message_chars: 4000, adapter_registered: true },
        ImPlatformDescriptor { platform: "dingtalk", max_message_chars: 4000, adapter_registered: true },
        ImPlatformDescriptor { platform: "wecom", max_message_chars: 4000, adapter_registered: true },
        ImPlatformDescriptor { platform: "wechat", max_message_chars: 4000, adapter_registered: true },
        ImPlatformDescriptor { platform: "slack", max_message_chars: 4000, adapter_registered: true },
        ImPlatformDescriptor { platform: "telegram", max_message_chars: 4096, adapter_registered: true },
        ImPlatformDescriptor { platform: "discord", max_message_chars: 2000, adapter_registered: true },
        ImPlatformDescriptor { platform: "imessage", max_message_chars: 4000, adapter_registered: true },
    ]
}

pub fn max_chars_for_platform(platform: &str) -> usize {
    match platform.trim().to_ascii_lowercase().as_str() {
        "discord" => 2000,
        "telegram" => 4096,
        _ => 4000,
    }
}

pub fn chunk_im_message(text: &str, max_chars: usize) -> Vec<String> {
    let cap = max_chars.max(16);
    if text.is_empty() {
        return vec![String::new()];
    }
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= cap {
        return vec![text.to_string()];
    }
    let mut chunks = Vec::new();
    let mut start = 0usize;
    while start < chars.len() {
        let remaining = chars.len() - start;
        if remaining <= cap {
            chunks.push(chars[start..].iter().collect());
            break;
        }
        let hard_end = start + cap;
        let split_nl = (start..hard_end).rev().find(|&i| chars[i] == '\n');
        let split_sp = (start..hard_end).rev().find(|&i| chars[i] == ' ');
        if let Some(pos) = split_nl.or(split_sp).filter(|&p| p > start) {
            chunks.push(chars[start..pos].iter().collect());
            start = pos + 1;
        } else {
            chunks.push(chars[start..hard_end].iter().collect());
            start = hard_end;
        }
    }
    chunks
}

// ---- Minimal Pure-Rust SHA-256 & HMAC-SHA256 (FIPS 180-4 / RFC 2104) ----
const K256: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

pub(crate) fn sha256(data: &[u8]) -> [u8; 32] {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let mut msg = data.to_vec();
    let bit_len = (data.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for block in msg.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K256[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }
    let mut out = [0u8; 32];
    for (idx, word) in h.iter().enumerate() {
        out[idx * 4..idx * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

pub fn hmac_sha256(key: &[u8], msg: &[u8]) -> [u8; 32] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha256(key);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = Vec::with_capacity(64 + msg.len());
    let mut opad = Vec::with_capacity(64 + 32);
    for b in k_block {
        ipad.push(b ^ 0x36);
        opad.push(b ^ 0x5c);
    }
    ipad.extend_from_slice(msg);
    let inner = sha256(&ipad);
    opad.extend_from_slice(&inner);
    sha256(&opad)
}

fn percent_encode_query(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push('%');
                out.push_str(&format!("{b:02X}"));
            }
        }
    }
    out
}

fn parse_creds_json(raw: &str) -> Value {
    let t = raw.trim();
    if t.starts_with('{') {
        serde_json::from_str(t).unwrap_or(Value::Null)
    } else {
        Value::Null
    }
}

fn json_str(v: &Value, keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Some(s) = v.get(*k).and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn is_http_url(raw: &str) -> bool {
    let t = raw.trim().to_ascii_lowercase();
    t.starts_with("http://") || t.starts_with("https://")
}

fn short_id(prefix: &str) -> String {
    format!("{prefix}_{}", &uuid::Uuid::new_v4().simple().to_string()[..12])
}

pub async fn test_im_connection(
    http: &Client,
    platform: &str,
    channel_id: &str,
    credentials: Option<&str>,
) -> ImConnectionTestResult {
    let raw = credentials.unwrap_or("").trim();
    if raw.is_empty() {
        return ImConnectionTestResult {
            ok: true,
            mode: "simulated".into(),
            detail: format!("No credentials configured for {platform}; running in simulated mode"),
        };
    }
    let parsed = parse_creds_json(raw);
    let webhook = json_str(&parsed, &["webhookUrl", "webhook", "gatewayUrl"])
        .or_else(|| is_http_url(raw).then(|| raw.to_string()));

    match platform.trim().to_ascii_lowercase().as_str() {
        "feishu" => {
            if let Some(url) = webhook {
                return ImConnectionTestResult {
                    ok: is_http_url(&url),
                    mode: "live-webhook".into(),
                    detail: format!("Feishu webhook endpoint ready: {url}"),
                };
            }
            if let (Some(app_id), Some(app_secret)) = (
                json_str(&parsed, &["appId"]),
                json_str(&parsed, &["appSecret"]),
            ) {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://open.feishu.cn".into());
                let url = format!("{}/open-apis/auth/v3/tenant_access_token/internal", api_base.trim_end_matches('/'));
                match http.post(&url).json(&json!({ "app_id": app_id, "app_secret": app_secret })).send().await {
                    Ok(resp) => {
                        let ok = resp.status().is_success();
                        let val: Value = resp.json().await.unwrap_or(Value::Null);
                        let code = val.get("code").and_then(Value::as_i64).unwrap_or(-1);
                        let passed = ok && code == 0;
                        return ImConnectionTestResult {
                            ok: passed,
                            mode: if passed { "live".into() } else { "auth-error".into() },
                            detail: if passed {
                                "Feishu OpenAPI tenant token verified".into()
                            } else {
                                val.get("msg").and_then(Value::as_str).unwrap_or("Auth failed").to_string()
                            },
                        };
                    }
                    Err(e) => {
                        return ImConnectionTestResult {
                            ok: false,
                            mode: "network-error".into(),
                            detail: e.to_string(),
                        }
                    }
                }
            }
            ImConnectionTestResult {
                ok: true,
                mode: "simulated".into(),
                detail: "Feishu credentials stored (simulated fallback)".into(),
            }
        }
        "dingtalk" => {
            if let Some(url) = webhook {
                let signed = json_str(&parsed, &["secret", "signSecret"]).is_some();
                return ImConnectionTestResult {
                    ok: is_http_url(&url),
                    mode: "live-webhook".into(),
                    detail: format!(
                        "DingTalk webhook ready: {url}{}",
                        if signed { " (HMAC-SHA256 signed)" } else { "" }
                    ),
                };
            }
            ImConnectionTestResult {
                ok: true,
                mode: "simulated".into(),
                detail: "DingTalk simulated mode".into(),
            }
        }
        "wecom" => {
            if let Some(url) = webhook {
                return ImConnectionTestResult {
                    ok: is_http_url(&url),
                    mode: "live-webhook".into(),
                    detail: format!("WeCom webhook ready: {url}"),
                };
            }
            if let (Some(corp_id), Some(corp_secret)) = (
                json_str(&parsed, &["corpId"]),
                json_str(&parsed, &["corpSecret"]),
            ) {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://qyapi.weixin.qq.com".into());
                let url = format!(
                    "{}/cgi-bin/gettoken?corpid={}&corpsecret={}",
                    api_base.trim_end_matches('/'),
                    percent_encode_query(&corp_id),
                    percent_encode_query(&corp_secret)
                );
                return match http.get(&url).send().await {
                    Ok(resp) => {
                        let val: Value = resp.json().await.unwrap_or(Value::Null);
                        let passed = val.get("errcode").and_then(Value::as_i64) == Some(0);
                        ImConnectionTestResult {
                            ok: passed,
                            mode: if passed { "live-app".into() } else { "auth-error".into() },
                            detail: val
                                .get("errmsg")
                                .and_then(Value::as_str)
                                .unwrap_or("WeCom token check")
                                .to_string(),
                        }
                    }
                    Err(e) => ImConnectionTestResult {
                        ok: false,
                        mode: "network-error".into(),
                        detail: e.to_string(),
                    },
                };
            }
            ImConnectionTestResult {
                ok: true,
                mode: "simulated".into(),
                detail: "WeCom simulated mode".into(),
            }
        }
        "wechat" => {
            if let Some(url) = webhook {
                return ImConnectionTestResult {
                    ok: is_http_url(&url),
                    mode: "live-ilink".into(),
                    detail: format!("WeChat iLink gateway configured: {url}"),
                };
            }
            ImConnectionTestResult {
                ok: true,
                mode: "simulated".into(),
                detail: "WeChat iLink simulated mode".into(),
            }
        }
        "slack" => {
            if let Some(url) = webhook {
                return ImConnectionTestResult {
                    ok: is_http_url(&url),
                    mode: "live-webhook".into(),
                    detail: format!("Slack webhook ready: {url}"),
                };
            }
            let token = json_str(&parsed, &["botToken", "token"]).or_else(|| {
                (raw.starts_with("xoxb-") || raw.starts_with("xoxp-")).then(|| raw.to_string())
            });
            if let Some(tok) = token {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://slack.com".into());
                let url = format!("{}/api/auth.test", api_base.trim_end_matches('/'));
                return match http.post(&url).bearer_auth(&tok).send().await {
                    Ok(resp) => {
                        let val: Value = resp.json().await.unwrap_or(Value::Null);
                        let passed = val.get("ok").and_then(Value::as_bool) == Some(true);
                        ImConnectionTestResult {
                            ok: passed,
                            mode: if passed { "live".into() } else { "auth-error".into() },
                            detail: if passed {
                                format!(
                                    "Connected Slack {} (@{})",
                                    val.get("team").and_then(Value::as_str).unwrap_or("Slack"),
                                    val.get("user").and_then(Value::as_str).unwrap_or("bot")
                                )
                            } else {
                                val.get("error").and_then(Value::as_str).unwrap_or("auth.test failed").to_string()
                            },
                        }
                    }
                    Err(e) => ImConnectionTestResult {
                        ok: false,
                        mode: "network-error".into(),
                        detail: e.to_string(),
                    },
                };
            }
            ImConnectionTestResult {
                ok: true,
                mode: "simulated".into(),
                detail: "Slack simulated mode".into(),
            }
        }
        "telegram" => {
            let token = json_str(&parsed, &["botToken", "bot_token"])
                .or_else(|| (!raw.starts_with('{') && raw.contains(':')).then(|| raw.to_string()));
            if let Some(tok) = token {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://api.telegram.org".into());
                let url = format!("{}/bot{tok}/getMe", api_base.trim_end_matches('/'));
                return match http.get(&url).send().await {
                    Ok(resp) => {
                        let val: Value = resp.json().await.unwrap_or(Value::Null);
                        let passed = val.get("ok").and_then(Value::as_bool) == Some(true);
                        ImConnectionTestResult {
                            ok: passed,
                            mode: if passed { "live".into() } else { "auth-error".into() },
                            detail: if passed {
                                format!(
                                    "Connected Telegram @{}",
                                    val.pointer("/result/username").and_then(Value::as_str).unwrap_or("bot")
                                )
                            } else {
                                val.get("description").and_then(Value::as_str).unwrap_or("getMe failed").to_string()
                            },
                        }
                    }
                    Err(e) => ImConnectionTestResult {
                        ok: false,
                        mode: "network-error".into(),
                        detail: e.to_string(),
                    },
                };
            }
            ImConnectionTestResult {
                ok: true,
                mode: "simulated".into(),
                detail: "Telegram simulated mode".into(),
            }
        }
        "discord" => {
            if let Some(url) = webhook {
                return ImConnectionTestResult {
                    ok: is_http_url(&url),
                    mode: "live-webhook".into(),
                    detail: format!("Discord webhook ready: {url}"),
                };
            }
            let token = json_str(&parsed, &["botToken", "token"]).or_else(|| {
                (!raw.starts_with('{') && raw.split('.').count() == 3).then(|| raw.to_string())
            });
            if let Some(tok) = token {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://discord.com/api/v10".into());
                let url = format!("{}/users/@me", api_base.trim_end_matches('/'));
                return match http.get(&url).header("Authorization", format!("Bot {tok}")).send().await {
                    Ok(resp) => {
                        let ok = resp.status().is_success();
                        let val: Value = resp.json().await.unwrap_or(Value::Null);
                        ImConnectionTestResult {
                            ok,
                            mode: if ok { "live".into() } else { "auth-error".into() },
                            detail: if ok {
                                format!(
                                    "Connected Discord @{}",
                                    val.get("username").and_then(Value::as_str).unwrap_or("bot")
                                )
                            } else {
                                val.get("message").and_then(Value::as_str).unwrap_or("Auth failed").to_string()
                            },
                        }
                    }
                    Err(e) => ImConnectionTestResult {
                        ok: false,
                        mode: "network-error".into(),
                        detail: e.to_string(),
                    },
                };
            }
            ImConnectionTestResult {
                ok: true,
                mode: "simulated".into(),
                detail: "Discord simulated mode".into(),
            }
        }
        "imessage" => {
            let live_requested = raw.eq_ignore_ascii_case("live")
                || json_str(&parsed, &["mode"])
                    .is_some_and(|m| m.eq_ignore_ascii_case("live"));
            if cfg!(target_os = "macos") {
                ImConnectionTestResult {
                    ok: true,
                    mode: if live_requested { "live-macos".into() } else { "ready".into() },
                    detail: format!("macOS Messages.app bridge ready for {channel_id}"),
                }
            } else {
                ImConnectionTestResult {
                    ok: true,
                    mode: "simulated".into(),
                    detail: "iMessage live AppleScript requires macOS host; using simulated mode".into(),
                }
            }
        }
        _ => ImConnectionTestResult {
            ok: false,
            mode: "unsupported".into(),
            detail: format!("Unsupported platform: {platform}"),
        },
    }
}

pub async fn deliver_im_outbound(
    http: &Client,
    platform: &str,
    channel_id: &str,
    credentials: Option<&str>,
    text: &str,
) -> ImDeliveryResult {
    let raw = credentials.unwrap_or("").trim();
    if raw.is_empty() {
        return ImDeliveryResult {
            delivered: true,
            external_message_id: short_id("sim"),
            status: "simulated".into(),
        };
    }
    let parsed = parse_creds_json(raw);
    let webhook = json_str(&parsed, &["webhookUrl", "webhook", "gatewayUrl"])
        .or_else(|| is_http_url(raw).then(|| raw.to_string()));

    match platform.trim().to_ascii_lowercase().as_str() {
        "feishu" => {
            if let Some(url) = webhook {
                let mut body = json!({
                    "msg_type": "text",
                    "content": { "text": text }
                });
                if let Some(secret) = json_str(&parsed, &["secret"]) {
                    let ts = chrono::Utc::now().timestamp();
                    let str_to_sign = format!("{ts}\n{secret}");
                    let sig = base64::engine::general_purpose::STANDARD
                        .encode(hmac_sha256(str_to_sign.as_bytes(), &[]));
                    body["timestamp"] = Value::String(ts.to_string());
                    body["sign"] = Value::String(sig);
                }
                return post_json(http, &url, None, &body, "fs").await;
            }
        }
        "dingtalk" => {
            if let Some(mut url) = webhook {
                if let Some(secret) = json_str(&parsed, &["secret", "signSecret"]) {
                    let ts = chrono::Utc::now().timestamp_millis();
                    let s = format!("{ts}\n{secret}");
                    let sig = base64::engine::general_purpose::STANDARD
                        .encode(hmac_sha256(secret.as_bytes(), s.as_bytes()));
                    let sep = if url.contains('?') { '&' } else { '?' };
                    url = format!("{url}{sep}timestamp={ts}&sign={}", percent_encode_query(&sig));
                }
                let body = json!({
                    "msgtype": "markdown",
                    "markdown": { "title": "MateOne", "text": text }
                });
                return post_json(http, &url, None, &body, "dt").await;
            }
        }
        "wecom" => {
            if let Some(url) = webhook {
                let body = json!({
                    "msgtype": "markdown",
                    "markdown": { "content": text }
                });
                return post_json(http, &url, None, &body, "wc").await;
            }
        }
        "wechat" => {
            if let Some(url) = webhook {
                let tok = json_str(&parsed, &["token", "ilinkToken"]);
                let body = json!({
                    "protocol": "wechat-ilink-v1",
                    "toChannel": channel_id,
                    "text": text
                });
                return post_json(http, &url, tok.as_deref(), &body, "ilink").await;
            }
        }
        "slack" => {
            if let Some(url) = webhook {
                let body = json!({ "text": text });
                return post_json(http, &url, None, &body, "sl").await;
            }
            let tok = json_str(&parsed, &["botToken", "token"]).or_else(|| {
                (raw.starts_with("xoxb-") || raw.starts_with("xoxp-")).then(|| raw.to_string())
            });
            if let Some(token) = tok {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://slack.com".into());
                let url = format!("{}/api/chat.postMessage", api_base.trim_end_matches('/'));
                let body = json!({ "channel": channel_id, "text": text });
                return post_json(http, &url, Some(&token), &body, "sl").await;
            }
        }
        "telegram" => {
            let tok = json_str(&parsed, &["botToken", "bot_token"])
                .or_else(|| (!raw.starts_with('{') && raw.contains(':')).then(|| raw.to_string()));
            if let Some(token) = tok {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://api.telegram.org".into());
                let url = format!("{}/bot{token}/sendMessage", api_base.trim_end_matches('/'));
                let body = json!({ "chat_id": channel_id, "text": text, "parse_mode": "Markdown" });
                return post_json(http, &url, None, &body, "tg").await;
            }
        }
        "discord" => {
            if let Some(url) = webhook {
                let body = json!({ "content": text });
                return post_json(http, &url, None, &body, "dc").await;
            }
            let tok = json_str(&parsed, &["botToken", "token"]).or_else(|| {
                (!raw.starts_with('{') && raw.split('.').count() == 3).then(|| raw.to_string())
            });
            if let Some(token) = tok {
                let api_base = json_str(&parsed, &["apiBase"])
                    .unwrap_or_else(|| "https://discord.com/api/v10".into());
                let url = format!("{}/channels/{channel_id}/messages", api_base.trim_end_matches('/'));
                let res = http
                    .post(&url)
                    .header("Authorization", format!("Bot {token}"))
                    .json(&json!({ "content": text }))
                    .send()
                    .await;
                return match res {
                    Ok(r) if r.status().is_success() => ImDeliveryResult {
                        delivered: true,
                        external_message_id: short_id("dc_live"),
                        status: "delivered".into(),
                    },
                    _ => ImDeliveryResult {
                        delivered: false,
                        external_message_id: short_id("dc_err"),
                        status: "failed".into(),
                    },
                };
            }
        }
        "imessage" => {
            #[cfg(target_os = "macos")]
            {
                let live_requested = raw.eq_ignore_ascii_case("live")
                    || json_str(&parsed, &["mode"])
                        .is_some_and(|m| m.eq_ignore_ascii_case("live"));
                if live_requested && !channel_id.trim().is_empty() {
                    let safe_text = text.replace('\\', "\\\\").replace('"', "\\\"");
                    let safe_rec = channel_id.trim().replace('\\', "\\\\").replace('"', "\\\"");
                    let script = format!(
                        "tell application \"Messages\"\n\
                         set targetService to 1st account whose service type = iMessage\n\
                         set targetBuddy to participant \"{safe_rec}\" of targetService\n\
                         send \"{safe_text}\" to targetBuddy\n\
                         end tell"
                    );
                    let ok = std::process::Command::new("osascript")
                        .args(["-e", &script])
                        .status()
                        .is_ok_and(|s| s.success());
                    return ImDeliveryResult {
                        delivered: ok,
                        external_message_id: short_id("imsg_live"),
                        status: if ok { "delivered".into() } else { "failed".into() },
                    };
                }
            }
        }
        _ => {}
    }

    ImDeliveryResult {
        delivered: true,
        external_message_id: short_id("sim"),
        status: "simulated".into(),
    }
}

async fn post_json(
    http: &Client,
    url: &str,
    bearer: Option<&str>,
    body: &Value,
    prefix: &str,
) -> ImDeliveryResult {
    let mut req = http.post(url).json(body);
    if let Some(tok) = bearer {
        req = req.bearer_auth(tok);
    }
    match req.send().await {
        Ok(resp) if resp.status().is_success() => ImDeliveryResult {
            delivered: true,
            external_message_id: short_id(&format!("{prefix}_live")),
            status: "delivered".into(),
        },
        _ => ImDeliveryResult {
            delivered: false,
            external_message_id: short_id(&format!("{prefix}_err")),
            status: "failed".into(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_sha256_matches_rfc4231_vector_1() {
        let key = [0x0bu8; 20];
        let data = b"Hi There";
        let mac = hmac_sha256(&key, data);
        let hex: String = mac.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex,
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );
    }

    #[test]
    fn lists_all_eight_platforms_and_chunks_respect_boundaries() {
        let plats = supported_im_platforms();
        assert_eq!(plats.len(), 8);
        assert!(plats.iter().any(|p| p.platform == "imessage"));

        let chunks = chunk_im_message("line one text\nline two longer body", 18);
        assert_eq!(chunks.len(), 3);
        assert!(chunks.iter().all(|c| c.chars().count() <= 18));
    }
}
