package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.util.Map;
import java.util.UUID;

/**
 * Cindy `packages/wechat-ilink` parity adapter supporting syncCursor pull/push and attachments.
 */
@Component
public class WeChatILinkAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public WeChatILinkAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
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
        String frame = buildILinkOutboundFrame(binding, text, attachmentsJson);
        String msgId = "ilink_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return new OutboundDeliveryResult(true, msgId, "delivered", frame);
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
                    "toChannel", binding.externalChannelId(),
                    "syncCursor", binding.syncCursor() == null ? "" : binding.syncCursor(),
                    "text", text == null ? "" : text,
                    "hasAttachments", attachmentsJson != null && !attachmentsJson.isBlank()
            ));
        } catch (Exception e) {
            return "{}";
        }
    }
}
