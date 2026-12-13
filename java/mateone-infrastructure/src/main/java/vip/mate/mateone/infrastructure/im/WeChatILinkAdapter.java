package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;

/**
 * WeChat iLink duplex adapter supporting gateway HTTP push, syncCursor, and attachments.
 */
@Component
public class WeChatILinkAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public WeChatILinkAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    @Override
    public String platform() {
        return "wechat";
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
        String frame = buildILinkOutboundFrame(binding, text, attachmentsJson);
        ILinkCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null || creds.gatewayUrl() == null || creds.gatewayUrl().isBlank()) {
            String msgId = "ilink_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
            return new OutboundDeliveryResult(true, msgId, "simulated", frame);
        }
        try {
            HttpRequest.Builder req = HttpRequest.newBuilder()
                    .uri(URI.create(creds.gatewayUrl()))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json");
            if (creds.token() != null && !creds.token().isBlank()) {
                req.header("Authorization", "Bearer " + creds.token());
            }
            HttpResponse<String> resp = httpClient.send(
                    req.POST(HttpRequest.BodyPublishers.ofString(frame, StandardCharsets.UTF_8)).build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8)
            );
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300;
            String msgId = "ilink_live_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            return new OutboundDeliveryResult(ok, msgId, ok ? "delivered" : "failed", resp.body() != null ? resp.body() : frame);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", frame);
        }
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        ILinkCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null || creds.gatewayUrl() == null || creds.gatewayUrl().isBlank()) {
            return new ConnectionTestResult(true, "simulated", "No iLink gateway URL configured; using simulated WeChat iLink delivery");
        }
        try {
            URI uri = URI.create(creds.gatewayUrl());
            if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) {
                return new ConnectionTestResult(false, "invalid-gateway", "Gateway URL must start with http:// or https://");
            }
            return new ConnectionTestResult(true, "live-ilink", "WeChat iLink gateway configured: " + uri.getHost());
        } catch (Exception ex) {
            return new ConnectionTestResult(false, "invalid-gateway", ex.getMessage());
        }
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            String msgId = root.path("msgSeq").asText(root.path("msgId").asText(""));
            String sender = root.path("fromUser").asText("");
            String content = root.path("content").asText("");
            String syncCursor = root.path("syncCursor").asText("");
            String attachments = root.has("attachments") && !root.get("attachments").isNull()
                    ? objectMapper.writeValueAsString(root.get("attachments"))
                    : null;
            String nextCursor = syncCursor.isBlank() ? null : syncCursor;
            return new InboundNormalizedMessage(msgId, sender, content, attachments, nextCursor, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    public String buildILinkOutboundFrame(ImBinding binding, String text, String attachmentsJson) {
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "protocol", "wechat-ilink-v1",
                    "toChannel", binding.externalChannelId() == null ? "" : binding.externalChannelId(),
                    "syncCursor", binding.syncCursor() == null ? "" : binding.syncCursor(),
                    "text", text == null ? "" : text,
                    "hasAttachments", attachmentsJson != null && !attachmentsJson.isBlank()
            ));
        } catch (Exception e) {
            return "{}";
        }
    }

    private record ILinkCredentials(String gatewayUrl, String token) {
    }

    private ILinkCredentials parseCredentials(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return new ILinkCredentials(trimmed, null);
        }
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                String gw = n.path("gatewayUrl").asText(n.path("webhookUrl").asText(""));
                String tok = n.path("token").asText(n.path("ilinkToken").asText(""));
                if (gw.isBlank()) return null;
                return new ILinkCredentials(gw.trim(), tok.isBlank() ? null : tok.trim());
            } catch (Exception ignored) {
                return null;
            }
        }
        return null;
    }
}
