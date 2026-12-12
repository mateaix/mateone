package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.util.Map;
import java.util.UUID;

@Component
public class DiscordAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public DiscordAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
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
        try {
            String json = objectMapper.writeValueAsString(Map.of(
                    "channel_id", binding.externalChannelId(),
                    "content", text == null ? "" : text
            ));
            String msgId = "dc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            return new OutboundDeliveryResult(true, msgId, "delivered", json);
        } catch (Exception e) {
            return new OutboundDeliveryResult(false, null, "failed", "{}");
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
}
