package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@Component
public class FeishuAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public FeishuAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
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
        String cardJson = buildInteractiveCardJson("MateOne Notification", text, List.of());
        String msgId = "om_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return new OutboundDeliveryResult(true, msgId, "delivered", cardJson);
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
            return new InboundNormalizedMessage(msgId, senderId, contentText, null, null, null);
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
