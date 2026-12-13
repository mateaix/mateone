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
public class TelegramAdapter implements ImTransportPort {

    private static final String DEFAULT_API_BASE = "https://api.telegram.org";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public TelegramAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    @Override
    public String platform() {
        return "telegram";
    }

    @Override
    public int maxMessageChars() {
        return 4096;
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
            String json = objectMapper.writeValueAsString(Map.of(
                    "chat_id", binding.externalChannelId() == null ? "" : binding.externalChannelId(),
                    "text", text == null ? "" : text,
                    "parse_mode", "Markdown"
            ));
            TelegramCredentials creds = parseCredentials(decryptedCredentials);
            if (creds == null) {
                String msgId = "tg_sim_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
                return new OutboundDeliveryResult(true, msgId, "simulated", json);
            }
            String url = creds.apiBase().replaceAll("/+$", "") + "/bot" + creds.botToken() + "/sendMessage";
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode resJson = parseJsonSafely(resp.body());
            boolean ok = resp.statusCode() >= 200 && resp.statusCode() < 300 && resJson.path("ok").asBoolean(false);
            String extId = resJson.path("result").path("message_id").asText(null);
            return new OutboundDeliveryResult(ok, extId, ok ? "delivered" : "failed", resp.body() != null ? resp.body() : "{}");
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", "{\"error\":\"" + escape(e.getMessage()) + "\"}");
        }
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        TelegramCredentials creds = parseCredentials(decryptedCredentials);
        if (creds == null) {
            return new ConnectionTestResult(true, "simulated", "No Bot Token configured; using simulated Telegram delivery");
        }
        try {
            String url = creds.apiBase().replaceAll("/+$", "") + "/bot" + creds.botToken() + "/getMe";
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(8))
                    .GET()
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            JsonNode json = parseJsonSafely(resp.body());
            if (resp.statusCode() >= 200 && resp.statusCode() < 300 && json.path("ok").asBoolean(false)) {
                String username = json.path("result").path("username").asText("bot");
                return new ConnectionTestResult(true, "live", "Connected Telegram bot @" + username);
            }
            return new ConnectionTestResult(false, "auth-error",
                    json.path("description").asText("HTTP " + resp.statusCode()));
        } catch (Exception ex) {
            return new ConnectionTestResult(false, "network-error", ex.getMessage());
        }
    }

    private record TelegramCredentials(String botToken, String apiBase) {
    }

    private TelegramCredentials parseCredentials(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                String token = n.path("botToken").asText(n.path("bot_token").asText(""));
                if (token.isBlank()) return null;
                String apiBase = n.path("apiBase").asText(DEFAULT_API_BASE);
                if (apiBase.isBlank()) apiBase = DEFAULT_API_BASE;
                return new TelegramCredentials(token.trim(), apiBase.trim());
            } catch (Exception ignored) {
                return null;
            }
        }
        return new TelegramCredentials(trimmed, DEFAULT_API_BASE);
    }

    private JsonNode parseJsonSafely(String body) {
        if (body == null || body.isBlank()) return objectMapper.createObjectNode();
        try {
            return objectMapper.readTree(body);
        } catch (Exception e) {
            return objectMapper.createObjectNode();
        }
    }

    private static String escape(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            JsonNode msg = root.has("message") ? root.get("message") : root.path("edited_message");
            String msgId = msg.path("message_id").asText("");
            String sender = msg.path("from").path("id").asText("");
            String text = msg.path("text").asText("");
            return new InboundNormalizedMessage(msgId, sender, text, null, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }
}
