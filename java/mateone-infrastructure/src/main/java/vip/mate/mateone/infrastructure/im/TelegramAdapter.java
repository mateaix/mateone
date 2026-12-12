package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.util.Map;
import java.util.UUID;

@Component
public class TelegramAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public TelegramAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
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
        try {
            String json = objectMapper.writeValueAsString(Map.of(
                    "chat_id", binding.externalChannelId(),
                    "text", text == null ? "" : text,
                    "parse_mode", "Markdown"
            ));
            String msgId = "tg_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            return new OutboundDeliveryResult(true, msgId, "delivered", json);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", "{}");
        }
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
