package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Component
public class FeishuAdapter implements ImTransportPort {

    private static final String DEFAULT_OPEN_API = "https://open.feishu.cn";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public FeishuAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    @Override
    public String platform() {
        return "feishu";
    }

    @Override
    public int maxMessageChars() {
        return 4000;
    }

    @Override
    public OutboundDeliveryResult sendMessage(ImBinding binding, String text, String attachmentsJson) {
        return sendMessage(binding, "", text, attachmentsJson);
    }

    @Override
    public OutboundDeliveryResult sendMessage(
            ImBinding binding,
            String decryptedCredentials,
            String text,
            String attachmentsJson
    ) {
        String cardJson = buildInteractiveCardJson("MateOne Notification", text, List.of());
        FeishuCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null) {
            String msgId = "om_sim_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            return new OutboundDeliveryResult(true, msgId, "simulated", cardJson);
        }
        if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
            return postWebhook(creds.webhookUrl(), creds.secret(), text, cardJson);
        }
        if (creds.appId() != null && !creds.appId().isBlank() && creds.appSecret() != null && !creds.appSecret().isBlank()) {
            return sendViaOpenApi(binding, creds, cardJson);
        }
        String msgId = "om_sim_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        return new OutboundDeliveryResult(true, msgId, "simulated", cardJson);
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        FeishuCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null) {
            return new ConnectionTestResult(true, "simulated", "No credentials configured; using simulated Feishu card delivery");
        }
        if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
            try {
                URI uri = URI.create(creds.webhookUrl());
                if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) {
                    return new ConnectionTestResult(false, "invalid-webhook", "Webhook URL must start with http:// or https://");
                }
                return new ConnectionTestResult(true, "live-webhook", "Webhook endpoint ready: " + uri.getHost());
            } catch (Exception ex) {
                return new ConnectionTestResult(false, "invalid-webhook", ex.getMessage());
            }
        }
        if (creds.appId() != null && !creds.appId().isBlank() && creds.appSecret() != null && !creds.appSecret().isBlank()) {
            try {
                String token = fetchTenantAccessToken(creds);
                return new ConnectionTestResult(true, "live-openapi",
                        "Authenticated tenant_access_token (" + Math.min(8, token.length()) + " chars prefix verified)");
            } catch (Exception ex) {
                return new ConnectionTestResult(false, "openapi-error", ex.getMessage());
            }
        }
        return new ConnectionTestResult(false, "invalid-credentials", "Provide a webhook URL or JSON {\"appId\",\"appSecret\"}");
    }

    private OutboundDeliveryResult postWebhook(String webhookUrl, String secret, String text, String cardJson) {
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            if (secret != null && !secret.isBlank()) {
                long ts = Instant.now().getEpochSecond();
                body.put("timestamp", String.valueOf(ts));
                body.put("sign", computeWebhookSign(ts, secret));
            }
            body.put("msg_type", "interactive");
            body.put("card", objectMapper.readTree(cardJson));
            String payload = objectMapper.writeValueAsString(body);
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(webhookUrl))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode resJson = parseJsonSafely(resp.body());
            int code = resJson.has("code") ? resJson.path("code").asInt(-1) : resJson.path("StatusCode").asInt(resp.statusCode() < 300 ? 0 : -1);
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300 && code == 0;
            String extId = resJson.path("data").path("message_id").asText("om_wh_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10));
            if (ok) {
                return new OutboundDeliveryResult(true, extId, "delivered", resp.body() != null ? resp.body() : "{}");
            }
            String apiMsg = resJson.has("msg") ? resJson.path("msg").asText("") : resJson.path("StatusMessage").asText("");
            PermanentClassification classified = classifyFeishuError(code, apiMsg);
            String detailJson = classified != null
                    ? buildFailureDetailJson(code, classified.scope(), classified.hint(), resp.body())
                    : (resp.body() != null ? resp.body() : "{}");
            String status = classified != null ? classified.status() : "failed";
            return new OutboundDeliveryResult(false, extId, status, detailJson);
        } catch (Exception ex) {
            return new OutboundDeliveryResult(false, null, "failed", "{\"error\":\"" + escape(ex.getMessage()) + "\"}");
        }
    }

    private OutboundDeliveryResult sendViaOpenApi(ImBinding binding, FeishuCredentials creds, String cardJson) {
        try {
            String token = fetchTenantAccessToken(creds);
            String channelId = binding.externalChannelId() == null ? "" : binding.externalChannelId().trim();
            String idType = (creds.receiveIdType() != null && !creds.receiveIdType().isBlank())
                    ? creds.receiveIdType()
                    : (channelId.startsWith("ou_") ? "open_id" : "chat_id");
            String apiBase = creds.apiBase().replaceAll("/+$", "");
            String url = apiBase + "/open-apis/im/v1/messages?receive_id_type=" + idType;
            String body = objectMapper.writeValueAsString(Map.of(
                    "receive_id", channelId,
                    "msg_type", "interactive",
                    "content", cardJson
            ));
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json; charset=utf-8")
                    .header("Authorization", "Bearer " + token)
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode json = parseJsonSafely(resp.body());
            int code = json.path("code").asInt(-1);
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300 && code == 0;
            String extId = json.path("data").path("message_id").asText(null);
            if (ok) {
                return new OutboundDeliveryResult(true, extId, "delivered", resp.body() != null ? resp.body() : "{}");
            }
            String apiMsg = json.path("msg").asText("");
            PermanentClassification classified = classifyFeishuError(code, apiMsg);
            String detailJson = classified != null
                    ? buildFailureDetailJson(code, classified.scope(), classified.hint(), resp.body())
                    : (resp.body() != null ? resp.body() : "{}");
            String status = classified != null ? classified.status() : "failed";
            return new OutboundDeliveryResult(false, extId, status, detailJson);
        } catch (Exception ex) {
            return new OutboundDeliveryResult(false, null, "failed", "{\"error\":\"" + escape(ex.getMessage()) + "\"}");
        }
    }

    private record PermanentClassification(String status, String scope, String hint) {
    }

    private static PermanentClassification classifyFeishuError(int code, String apiMsg) {
        return switch (code) {
            case 99991672 -> new PermanentClassification(
                    "permission_denied",
                    "app",
                    "Missing Feishu OpenAPI scope (e.g. im:message:send_as_bot). Enable the required scope and republish the app."
            );
            case 99991663, 99991664, 99991668 -> new PermanentClassification(
                    "permission_denied",
                    "app",
                    "Feishu app credentials or tenant_access_token unauthorized."
            );
            case 230002 -> new PermanentClassification(
                    "chat_permission_denied",
                    "chat",
                    "Bot is not a member of the target Feishu chat."
            );
            case 230013, 230027 -> new PermanentClassification(
                    "chat_permission_denied",
                    "chat",
                    "Bot lacks permission to send messages to this Feishu chat."
            );
            case 19021 -> new PermanentClassification(
                    "permission_denied",
                    "webhook",
                    "Feishu custom bot webhook signature verification failed. Check the signing secret."
            );
            case 19022 -> new PermanentClassification(
                    "permission_denied",
                    "webhook",
                    "Caller IP is not allowed by the Feishu custom bot webhook IP allowlist."
            );
            case 19024 -> new PermanentClassification(
                    "permission_denied",
                    "webhook",
                    "Message does not match any required Feishu custom bot webhook security keyword."
            );
            case 9499 -> new PermanentClassification(
                    "permanent_error",
                    "webhook",
                    "Invalid Feishu custom bot webhook request payload."
            );
            case 230001, 230006 -> new PermanentClassification(
                    "permanent_error",
                    "target",
                    "Invalid or unknown Feishu receive_id target."
            );
            default -> {
                if (apiMsg != null && apiMsg.toLowerCase().contains("access denied")) {
                    yield new PermanentClassification("permission_denied", "app", apiMsg);
                }
                yield null;
            }
        };
    }

    private String buildFailureDetailJson(int code, String scope, String hint, String rawBody) {
        try {
            Map<String, Object> detail = new LinkedHashMap<>();
            detail.put("errorCode", code);
            detail.put("permanent", true);
            detail.put("scope", scope);
            detail.put("hint", hint);
            detail.put("raw", rawBody == null ? "" : rawBody);
            return objectMapper.writeValueAsString(detail);
        } catch (Exception e) {
            return "{\"errorCode\":" + code + ",\"permanent\":true,\"scope\":\"" + escape(scope) + "\",\"hint\":\"" + escape(hint) + "\"}";
        }
    }

    private String fetchTenantAccessToken(FeishuCredentials creds) throws Exception {
        String apiBase = creds.apiBase().replaceAll("/+$", "");
        String body = objectMapper.writeValueAsString(Map.of(
                "app_id", creds.appId(),
                "app_secret", creds.appSecret()
        ));
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(apiBase + "/open-apis/auth/v3/tenant_access_token/internal"))
                .timeout(Duration.ofSeconds(8))
                .header("Content-Type", "application/json; charset=utf-8")
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                .build();
        HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        JsonNode json = parseJsonSafely(resp.body());
        if (resp.statusCode() < 200 || resp.statusCode() >= 300 || json.path("code").asInt(-1) != 0) {
            throw new IllegalStateException("Feishu token error: " + json.path("msg").asText("HTTP " + resp.statusCode()));
        }
        String token = json.path("tenant_access_token").asText("");
        if (token.isBlank()) {
            throw new IllegalStateException("Empty tenant_access_token");
        }
        return token;
    }

    private record FeishuCredentials(
            String webhookUrl,
            String secret,
            String appId,
            String appSecret,
            String apiBase,
            String receiveIdType
    ) {
    }

    private FeishuCredentials parseCredentials(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return new FeishuCredentials(trimmed, null, null, null, DEFAULT_OPEN_API, null);
        }
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                String wh = n.path("webhookUrl").asText("");
                if (wh.isBlank()) wh = n.path("webhook_url").asText("");
                String sec = n.path("secret").asText(null);
                String appId = n.path("appId").asText(n.path("app_id").asText(null));
                String appSecret = n.path("appSecret").asText(n.path("app_secret").asText(null));
                String apiBase = n.path("apiBase").asText(DEFAULT_OPEN_API);
                if (apiBase.isBlank()) apiBase = DEFAULT_OPEN_API;
                String idType = n.path("receiveIdType").asText(null);
                return new FeishuCredentials(wh, sec, appId, appSecret, apiBase, idType);
            } catch (Exception ignored) {
                return null;
            }
        }
        return null;
    }

    private JsonNode parseJsonSafely(String body) {
        if (body == null || body.isBlank()) return objectMapper.createObjectNode();
        try {
            return objectMapper.readTree(body);
        } catch (Exception e) {
            return objectMapper.createObjectNode();
        }
    }

    private static String computeWebhookSign(long timestamp, String secret) throws Exception {
        String stringToSign = timestamp + "\n" + secret;
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(stringToSign.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] signData = mac.doFinal(new byte[]{});
        return Base64.getEncoder().encodeToString(signData);
    }

    private static String escape(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            if (root.hasNonNull("challenge")) {
                return new InboundNormalizedMessage(
                        null, null, "", null, null, root.get("challenge").asText()
                );
            }
            String eventId = root.path("header").path("event_id").asText("");
            JsonNode msg = root.path("event").path("message");
            String msgId = msg.path("message_id").asText(eventId);
            String senderId = root.path("event").path("sender").path("sender_id").path("open_id").asText("");
            String rawContent = msg.path("content").asText("");
            String contentText = rawContent;
            if (rawContent.startsWith("{")) {
                try {
                    JsonNode inner = objectMapper.readTree(rawContent);
                    if (inner.hasNonNull("text")) {
                        contentText = inner.get("text").asText();
                    }
                } catch (Exception ignored) {
                }
            }

            List<Map<String, String>> mentionsOut = new ArrayList<>();
            JsonNode mentions = msg.path("mentions");
            if (mentions.isArray() && !mentions.isEmpty()) {
                for (JsonNode mention : mentions) {
                    String key = mention.path("key").asText("");
                    String name = mention.path("name").asText("");
                    String openId = mention.path("id").path("open_id").asText("");
                    if (!key.isBlank() && !name.isBlank()) {
                        contentText = contentText.replace(key, "@" + name);
                    }
                    Map<String, String> m = new LinkedHashMap<>();
                    if (!key.isBlank()) m.put("key", key);
                    if (!name.isBlank()) m.put("name", name);
                    if (!openId.isBlank()) m.put("openId", openId);
                    if (!m.isEmpty()) mentionsOut.add(m);
                }
                contentText = contentText.replaceAll("\\s{2,}", " ").trim();
            }

            Map<String, String> threadCtx = new LinkedHashMap<>();
            String rootId = msg.path("root_id").asText("");
            String parentId = msg.path("parent_id").asText("");
            String threadId = msg.path("thread_id").asText("");
            String chatId = msg.path("chat_id").asText("");
            String chatType = msg.path("chat_type").asText("");
            if (!rootId.isBlank()) threadCtx.put("rootId", rootId);
            if (!parentId.isBlank()) threadCtx.put("parentId", parentId);
            if (!threadId.isBlank()) threadCtx.put("threadId", threadId);
            if (!chatId.isBlank()) threadCtx.put("chatId", chatId);
            if (!chatType.isBlank()) threadCtx.put("chatType", chatType);

            String attachmentsJson = null;
            if (!threadCtx.isEmpty() || !mentionsOut.isEmpty()) {
                Map<String, Object> meta = new LinkedHashMap<>();
                if (!threadCtx.isEmpty()) meta.put("thread", threadCtx);
                if (!mentionsOut.isEmpty()) meta.put("mentions", mentionsOut);
                attachmentsJson = objectMapper.writeValueAsString(meta);
            }

            return new InboundNormalizedMessage(msgId, senderId, contentText, attachmentsJson, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    public String buildInteractiveCardJson(String title, String markdownBody, List<Map<String, String>> actions) {
        try {
            List<Map<String, Object>> elements = new java.util.ArrayList<>();
            elements.add(Map.of(
                    "tag", "div",
                    "text", Map.of("tag", "lark_md", "content", markdownBody == null ? "" : markdownBody)
            ));
            if (actions != null && !actions.isEmpty()) {
                List<Map<String, Object>> buttons = actions.stream()
                        .map(a -> Map.<String, Object>of(
                                "tag", "button",
                                "text", Map.of("tag", "plain_text", "content", a.getOrDefault("label", "Open")),
                                "type", "primary",
                                "value", Map.of("action", a.getOrDefault("action", ""))
                        ))
                        .toList();
                elements.add(Map.of("tag", "action", "actions", buttons));
            }
            Map<String, Object> card = Map.of(
                    "config", Map.of("wide_screen_mode", true),
                    "header", Map.of("title", Map.of("tag", "plain_text", "content", title == null ? "MateOne" : title)),
                    "elements", elements
            );
            return objectMapper.writeValueAsString(card);
        } catch (Exception e) {
            return "{}";
        }
    }
}
