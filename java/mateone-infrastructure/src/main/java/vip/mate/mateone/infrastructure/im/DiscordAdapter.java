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

@Component
public class DiscordAdapter implements ImTransportPort {

    private static final String DEFAULT_API_BASE = "https://discord.com/api/v10";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public DiscordAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    @Override
    public String platform() {
        return "discord";
    }

    @Override
    public int maxMessageChars() {
        return 2000;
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
            String simJson = objectMapper.writeValueAsString(Map.of(
                    "channel_id", binding.externalChannelId() == null ? "" : binding.externalChannelId(),
                    "content", text == null ? "" : text
            ));
            DiscordCredentials creds = parseCredentials(decryptedCredentials);
            if (creds == null) {
                String msgId = "dc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                return new OutboundDeliveryResult(true, msgId, "simulated", simJson);
            }
            if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
                String body = objectMapper.writeValueAsString(Map.of("content", text == null ? "" : text));
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create(creds.webhookUrl()))
                        .timeout(Duration.ofSeconds(10))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                        .build();
                HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300;
                JsonNode node = parseJsonSafely(resp.body());
                String msgId = node.path("id").asText("dc_live_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10));
                return new OutboundDeliveryResult(ok, msgId, ok ? "delivered" : "failed", resp.body() != null ? resp.body() : "{}");
            }
            if (creds.botToken() != null && !creds.botToken().isBlank()) {
                String body = objectMapper.writeValueAsString(Map.of("content", text == null ? "" : text));
                String channelId = binding.externalChannelId() == null ? "" : binding.externalChannelId().trim();
                String url = creds.apiBase().replaceAll("/+$", "") + "/channels/" + channelId + "/messages";
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create(url))
                        .timeout(Duration.ofSeconds(10))
                        .header("Content-Type", "application/json")
                        .header("Authorization", "Bot " + creds.botToken())
                        .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                        .build();
                HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300;
                JsonNode node = parseJsonSafely(resp.body());
                String msgId = node.path("id").asText("dc_live_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10));
                return new OutboundDeliveryResult(ok, msgId, ok ? "delivered" : "failed", resp.body() != null ? resp.body() : "{}");
            }
            String msgId = "dc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            return new OutboundDeliveryResult(true, msgId, "simulated", simJson);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", "{}");
        }
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        DiscordCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null) {
            return new ConnectionTestResult(true, "simulated", "No Discord webhook or Bot Token configured; using simulated delivery");
        }
        if (creds.webhookUrl() != null && !creds.webhookUrl().isBlank()) {
            try {
                URI uri = URI.create(creds.webhookUrl());
                if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) {
                    return new ConnectionTestResult(false, "invalid-webhook", "Webhook URL must start with http:// or https://");
                }
                return new ConnectionTestResult(true, "live-webhook", "Discord webhook ready: " + uri.getHost());
            } catch (Exception ex) {
                return new ConnectionTestResult(false, "invalid-webhook", ex.getMessage());
            }
        }
        try {
            String url = creds.apiBase().replaceAll("/+$", "") + "/users/@me";
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(8))
                    .header("Authorization", "Bot " + creds.botToken())
                    .GET()
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode json = parseJsonSafely(resp.body());
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                String username = json.path("username").asText("discord-bot");
                return new ConnectionTestResult(true, "live", "Connected Discord bot @" + username);
            }
            return new ConnectionTestResult(false, "auth-error", json.path("message").asText("HTTP " + resp.statusCode()));
        } catch (Exception ex) {
            return new ConnectionTestResult(false, "network-error", ex.getMessage());
        }
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            String msgId = root.path("id").asText("");
            String sender = root.path("author").path("id").asText("");
            String content = root.path("content").asText("");
            String attachments = root.has("attachments") && !root.get("attachments").isNull()
                    ? objectMapper.writeValueAsString(root.get("attachments"))
                    : null;
            return new InboundNormalizedMessage(msgId, sender, content, attachments, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    private record DiscordCredentials(String webhookUrl, String botToken, String apiBase) {
    }

    private DiscordCredentials parseCredentials(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return new DiscordCredentials(trimmed, null, DEFAULT_API_BASE);
        }
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                String webhook = n.path("webhookUrl").asText(n.path("webhook").asText(""));
                String token = n.path("botToken").asText(n.path("token").asText(""));
                String apiBase = n.path("apiBase").asText(DEFAULT_API_BASE);
                if (webhook.isBlank() && token.isBlank()) return null;
                return new DiscordCredentials(
                        webhook.isBlank() ? null : webhook.trim(),
                        token.isBlank() ? null : token.trim(),
                        apiBase.isBlank() ? DEFAULT_API_BASE : apiBase.trim()
                );
            } catch (Exception ignored) {
                return null;
            }
        }
        // Raw Discord bot tokens contain two dots (e.g. header.ts.hmac)
        if (trimmed.split("\\.").length == 3) {
            return new DiscordCredentials(null, trimmed, DEFAULT_API_BASE);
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
