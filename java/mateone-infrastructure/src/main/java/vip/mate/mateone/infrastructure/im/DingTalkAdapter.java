package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

@Component
public class DingTalkAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public DingTalkAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    @Override
    public String platform() {
        return "dingtalk";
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
        String payload = buildMarkdownPayload("MateOne", text);
        DingTalkCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null || creds.webhookUrl() == null || creds.webhookUrl().isBlank()) {
            String msgId = "dt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
            return new OutboundDeliveryResult(true, msgId, "simulated", payload);
        }
        try {
            String targetUrl = buildSignedWebhookUrl(creds.webhookUrl(), creds.secret());
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(targetUrl))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300;
            String body = resp.body() != null ? resp.body() : "{}";
            if (ok && body.trim().startsWith("{")) {
                JsonNode resNode = objectMapper.readTree(body);
                if (resNode.has("errcode") && resNode.path("errcode").asInt(0) != 0) {
                    ok = false;
                }
            }
            String msgId = "dt_live_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            return new OutboundDeliveryResult(ok, msgId, ok ? "delivered" : "failed", body);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", payload);
        }
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        DingTalkCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null || creds.webhookUrl() == null || creds.webhookUrl().isBlank()) {
            return new ConnectionTestResult(true, "simulated", "No DingTalk webhook URL configured; using simulated delivery");
        }
        try {
            URI uri = URI.create(creds.webhookUrl());
            if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) {
                return new ConnectionTestResult(false, "invalid-webhook", "Webhook URL must start with http:// or https://");
            }
            String signing = creds.secret() != null && !creds.secret().isBlank() ? " (HMAC-SHA256 signed)" : "";
            return new ConnectionTestResult(true, "live-webhook", "DingTalk webhook ready: " + uri.getHost() + signing);
        } catch (Exception ex) {
            return new ConnectionTestResult(false, "invalid-webhook", ex.getMessage());
        }
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            String msgId = root.path("msgId").asText("");
            String sender = root.path("senderStaffId").asText(root.path("senderId").asText(""));
            String content = root.path("text").path("content").asText("").trim();
            return new InboundNormalizedMessage(msgId, sender, content, null, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    public String buildMarkdownPayload(String title, String markdownText) {
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "msgtype", "markdown",
                    "markdown", Map.of(
                            "title", title == null ? "MateOne" : title,
                            "text", markdownText == null ? "" : markdownText
                    )
            ));
        } catch (Exception e) {
            return "{}";
        }
    }

    public static String buildSignedWebhookUrl(String webhookUrl, String secret) throws Exception {
        if (secret == null || secret.isBlank()) {
            return webhookUrl;
        }
        long timestamp = System.currentTimeMillis();
        String stringToSign = timestamp + "\n" + secret;
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] signData = mac.doFinal(stringToSign.getBytes(StandardCharsets.UTF_8));
        String sign = URLEncoder.encode(Base64.getEncoder().encodeToString(signData), StandardCharsets.UTF_8);
        String sep = webhookUrl.contains("?") ? "&" : "?";
        return webhookUrl + sep + "timestamp=" + timestamp + "&sign=" + sign;
    }

    private record DingTalkCredentials(String webhookUrl, String secret) {
    }

    private DingTalkCredentials parseCredentials(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return new DingTalkCredentials(trimmed, null);
        }
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                String webhook = n.path("webhookUrl").asText(n.path("webhook").asText(""));
                String secret = n.path("secret").asText(n.path("signSecret").asText(""));
                if (webhook.isBlank()) return null;
                return new DingTalkCredentials(webhook.trim(), secret.isBlank() ? null : secret.trim());
            } catch (Exception ignored) {
                return null;
            }
        }
        return null;
    }
}
