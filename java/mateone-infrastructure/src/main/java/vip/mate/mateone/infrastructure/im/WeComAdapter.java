package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.util.Map;
import java.util.UUID;

@Component
public class WeComAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public WeComAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public String platform() {
        return "wecom";
    }

    @Override
    public int maxMessageChars() {
        return 4000;
    }

    @Override
    public OutboundDeliveryResult sendMessage(ImBinding binding, String text, String attachmentsJson) {
        String payload = buildMarkdownPayload(text);
        String msgId = "wc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return new OutboundDeliveryResult(true, msgId, "delivered", payload);
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            String msgId = root.path("MsgId").asText(root.path("msgid").asText(""));
            String sender = root.path("FromUserName").asText(root.path("from").path("userid").asText(""));
            String content = root.path("Content").asText(root.path("text").path("content").asText(""));
            return new InboundNormalizedMessage(msgId, sender, content, null, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    public String buildMarkdownPayload(String markdown) {
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "msgtype", "markdown",
                    "markdown", Map.of("content", markdown == null ? "" : markdown)
            ));
        } catch (Exception e) {
            return "{}";
        }
    }
}
