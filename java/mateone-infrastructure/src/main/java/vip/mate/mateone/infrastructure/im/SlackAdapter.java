package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.util.Map;
import java.util.UUID;

/**
 * Slack Events API & Cindy `slack-hook-protocol` duplex adapter.
 */
@Component
public class SlackAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public SlackAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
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
        try {
            String json = objectMapper.writeValueAsString(Map.of(
                    "protocol", "slack-hook-duplex-v1",
                    "channel", binding.externalChannelId(),
                    "text", text == null ? "" : text
            ));
            String ts = System.currentTimeMillis() + "." + UUID.randomUUID().toString().substring(0, 6);
            return new OutboundDeliveryResult(true, ts, "delivered", json);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", "{}");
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
}
