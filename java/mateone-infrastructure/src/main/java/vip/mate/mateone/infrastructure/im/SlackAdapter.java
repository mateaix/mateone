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
 * Slack Events API &amp; Socket/Webhook duplex adapter.
 */
@Component
public class SlackAdapter implements ImTransportPort {

    private static final String DEFAULT_API_BASE = "https://slack.com";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public SlackAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    @Override
    public String platform() {
        return "slack";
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
        try {
            String simulatedJson = objectMapper.writeValueAsString(Map.of(
                    "protocol", "slack-hook-duplex-v1",
                    "channel", binding.externalChannelId() == null ? "" : binding.externalChannelId(),
                    "text", text == null ? "" : text
            ));
            SlackCredentials creds = parseCredentials(decryptedCredentials);
            if (creds == null) {
                String ts = System.currentTimeMillis() + "." + UUID.randomUUID().toString().substring(0, 6);
                return new OutboundDeliveryResult(true, ts, "simulated", simulatedJson);
            }
            if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
                String body = objectMapper.writeValueAsString(Map.of("text", text == null ? "" : text));
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create(creds.webhookUrl()))
                        .timeout(Duration.ofSeconds(10))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                        .build();
                HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300;
                String ts = System.currentTimeMillis() + "." + UUID.randomUUID().toString().substring(0, 6);
                return new OutboundDeliveryResult(ok, ts, ok ? "delivered" : "failed", resp.body() != null ? resp.body() : "{}");
            }
            if (creds.botToken() != null && !creds.botToken().isBlank()) {
                String body = objectMapper.writeValueAsString(Map.of(
                        "channel", binding.externalChannelId() == null ? "" : binding.externalChannelId(),
                        "text", text == null ? "" : text
                ));
                String url = creds.apiBase().replaceAll("/+$", "") + "/api/chat.postMessage";
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create(url))
                        .timeout(Duration.ofSeconds(10))
                        .header("Content-Type", "application/json; charset=utf-8")
                        .header("Authorization", "Bearer " + creds.botToken())
                        .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                        .build();
                HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                JsonNode node = parseJsonSafely(resp.body());
                boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300 && node.path("ok").asBoolean(false);
                String ts = node.path("ts").asText(System.currentTimeMillis() + ".0");
                return new OutboundDeliveryResult(ok, ts, ok ? "delivered" : "failed", resp.body() != null ? resp.body() : "{}");
            }
            String ts = System.currentTimeMillis() + "." + UUID.randomUUID().toString().substring(0, 6);
            return new OutboundDeliveryResult(true, ts, "simulated", simulatedJson);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", "{}");
        }
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        SlackCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null) {
            return new ConnectionTestResult(true, "simulated", "No Slack webhook or bot token configured; using simulated delivery");
        }
        if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
            try {
                URI uri = URI.create(creds.webhookUrl());
                if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) {
                    return new ConnectionTestResult(false, "invalid-webhook", "Webhook URL must start with http:// or https://");
                }
                return new ConnectionTestResult(true, "live-webhook", "Slack webhook ready: " + uri.getHost());
            } catch (Exception ex) {
                return new ConnectionTestResult(false, "invalid-webhook", ex.getMessage());
            }
        }
        try {
            String url = creds.apiBase().replaceAll("/+$", "") + "/api/auth.test";
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(8))
                    .header("Authorization", "Bearer " + creds.botToken())
                    .POST(HttpRequest.BodyPublishers.noBody())
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode json = parseJsonSafely(resp.body());
            if (resp.statusCode() >= 200 && resp.statusCode() < 300 && json.path("ok").asBoolean(false)) {
                String team = json.path("team").asText("Slack");
                String user = json.path("user").asText("bot");
                return new ConnectionTestResult(true, "live", "Connected Slack workspace " + team + " (@" + user + ")");
            }
            return new ConnectionTestResult(false, "auth-error", json.path("error").asText("HTTP " + resp.statusCode()));
        } catch (Exception ex) {
            return new ConnectionTestResult(false, "network-error", ex.getMessage());
        }
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            if ("url_verification".equals(root.path("type").asText("")) && root.hasNonNull("challenge")) {
                return new InboundNormalizedMessage(
                        null, null, "", null, null, root.get("challenge").asText()
                );
            }
            JsonNode event = root.path("event");
            String msgId = event.path("ts").asText("");
            String sender = event.path("user").asText("");
            String text = event.path("text").asText("");
            return new InboundNormalizedMessage(msgId, sender, text, null, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    private record SlackCredentials(String webhookUrl, String botToken, String apiBase) {
    }

    private SlackCredentials parseCredentials(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return new SlackCredentials(trimmed, null, DEFAULT_API_BASE);
        }
        if (trimmed.startsWith("xoxb-") || trimmed.startsWith("xoxp-")) {
            return new SlackCredentials(null, trimmed, DEFAULT_API_BASE);
        }
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                String webhook = n.path("webhookUrl").asText(n.path("webhook").asText(""));
                String token = n.path("botToken").asText(n.path("token").asText(""));
                String apiBase = n.path("apiBase").asText(DEFAULT_API_BASE);
                if (webhook.isBlank() && token.isBlank()) return null;
                return new SlackCredentials(
                        webhook.isBlank() ? null : webhook.trim(),
                        token.isBlank() ? null : token.trim(),
                        apiBase.isBlank() ? DEFAULT_API_BASE : apiBase.trim()
                );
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
}
