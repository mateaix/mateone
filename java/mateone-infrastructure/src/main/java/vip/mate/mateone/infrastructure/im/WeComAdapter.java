package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;

@Component
public class WeComAdapter implements ImTransportPort {

    private static final String DEFAULT_API_BASE = "https://qyapi.weixin.qq.com";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public WeComAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    @Override
    public String platform() {
        return "wecom";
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
        String payload = buildMarkdownPayload(text);
        WeComCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null) {
            String msgId = "wc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
            return new OutboundDeliveryResult(true, msgId, "simulated", payload);
        }
        if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
            return postWebhook(creds.webhookUrl(), payload);
        }
        if (creds.corpId() != null && creds.corpSecret() != null && creds.agentId() != null) {
            return sendViaCorpApi(binding, creds, text);
        }
        String msgId = "wc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return new OutboundDeliveryResult(true, msgId, "simulated", payload);
    }

    private OutboundDeliveryResult postWebhook(String webhookUrl, String payload) {
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(webhookUrl))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300;
            String body = resp.body() != null ? resp.body() : "{}";
            if (ok && body.trim().startsWith("{")) {
                JsonNode node = objectMapper.readTree(body);
                if (node.has("errcode") && node.path("errcode").asInt(0) != 0) ok = false;
            }
            return new OutboundDeliveryResult(ok, "wc_live_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12), ok ? "delivered" : "failed", body);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", payload);
        }
    }

    private OutboundDeliveryResult sendViaCorpApi(ImBinding binding, WeComCredentials creds, String text) {
        try {
            String token = fetchCorpToken(creds);
            if (token == null) {
                return new OutboundDeliveryResult(false, null, "failed", "{\"error\":\"failed to get WeCom token\"}");
            }
            String target = binding.externalChannelId() == null || binding.externalChannelId().isBlank()
                    ? "@all"
                    : binding.externalChannelId();
            String sendBody = objectMapper.writeValueAsString(Map.of(
                    "touser", target,
                    "msgtype", "markdown",
                    "agentid", Integer.parseInt(creds.agentId()),
                    "markdown", Map.of("content", text == null ? "" : text)
            ));
            String url = creds.apiBase().replaceAll("/+$", "") + "/cgi-bin/message/send?access_token="
                    + URLEncoder.encode(token, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(sendBody, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode json = objectMapper.readTree(resp.body());
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300 && json.path("errcode").asInt(0) == 0;
            String msgId = json.path("msgid").asText("wc_app_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10));
            return new OutboundDeliveryResult(ok, msgId, ok ? "delivered" : "failed", resp.body());
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", "{\"error\":\"wecom corp api failed\"}");
        }
    }

    private String fetchCorpToken(WeComCredentials creds) throws Exception {
        String url = creds.apiBase().replaceAll("/+$", "") + "/cgi-bin/gettoken?corpid="
                + URLEncoder.encode(creds.corpId(), StandardCharsets.UTF_8)
                + "&corpsecret=" + URLEncoder.encode(creds.corpSecret(), StandardCharsets.UTF_8);
        HttpRequest req = HttpRequest.newBuilder().uri(URI.create(url)).timeout(Duration.ofSeconds(8)).GET().build();
        HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        JsonNode json = objectMapper.readTree(resp.body());
        if (resp.statusCode() >= 200 && resp.statusCode() < 300 && json.path("errcode").asInt(0) == 0) {
            String tok = json.path("access_token").asText("");
            return tok.isBlank() ? null : tok;
        }
        return null;
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        WeComCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null) {
            return new ConnectionTestResult(true, "simulated", "No WeCom webhook or Corp credentials set; using simulated delivery");
        }
        if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
            try {
                URI uri = URI.create(creds.webhookUrl());
                if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) {
                    return new ConnectionTestResult(false, "invalid-webhook", "Webhook URL must start with http:// or https://");
                }
                return new ConnectionTestResult(true, "live-webhook", "WeCom webhook ready: " + uri.getHost());
            } catch (Exception ex) {
                return new ConnectionTestResult(false, "invalid-webhook", ex.getMessage());
            }
        }
        try {
            String tok = fetchCorpToken(creds);
            if (tok != null) {
                return new ConnectionTestResult(true, "live-app", "WeCom Corp API token verified (agentId=" + creds.agentId() + ")");
            }
            return new ConnectionTestResult(false, "auth-error", "Failed to obtain WeCom access_token");
        } catch (Exception ex) {
            return new ConnectionTestResult(false, "network-error", ex.getMessage());
        }
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            String msgId = root.path("MsgId").asText(root.path("msgid").asText(""));
            String sender = root.path("FromUserName").asText(root.path("from").path("userid").asText(""));
            String content = root.path("Content").asText(root.path("text").path("content").asText(""));
            return new InboundNormalizedMessage(msgId, sender, content, null, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    public String buildMarkdownPayload(String markdown) {
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "msgtype", "markdown",
                    "markdown", Map.of("content", markdown == null ? "" : markdown)
            ));
        } catch (Exception e) {
            return "{}";
        }
    }

    private record WeComCredentials(String webhookUrl, String corpId, String corpSecret, String agentId, String apiBase) {
    }

    private WeComCredentials parseCredentials(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return new WeComCredentials(trimmed, null, null, null, DEFAULT_API_BASE);
        }
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                String webhook = n.path("webhookUrl").asText(n.path("webhook").asText(""));
                if (!webhook.isBlank()) {
                    return new WeComCredentials(webhook.trim(), null, null, null, DEFAULT_API_BASE);
                }
                String corpId = n.path("corpId").asText("");
                String corpSecret = n.path("corpSecret").asText("");
                String agentId = n.path("agentId").asText("");
                String apiBase = n.path("apiBase").asText(DEFAULT_API_BASE);
                if (!corpId.isBlank() && !corpSecret.isBlank() && !agentId.isBlank()) {
                    return new WeComCredentials(null, corpId.trim(), corpSecret.trim(), agentId.trim(), apiBase.isBlank() ? DEFAULT_API_BASE : apiBase.trim());
                }
            } catch (Exception ignored) {
                return null;
            }
        }
        return null;
    }
}
