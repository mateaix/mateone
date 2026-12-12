package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.util.Map;
import java.util.UUID;

@Component
public class DingTalkAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public DingTalkAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public String platform() {
        return "dingtalk";
    }

    @Override
    public int maxMessageChars() {
        return 4000;
    }

    @Override
    public OutboundDeliveryResult sendMessage(ImBinding binding, String text, String attachmentsJson) {
        String payload = buildMarkdownPayload("MateOne", text);
        String msgId = "dt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return new OutboundDeliveryResult(true, msgId, "delivered", payload);
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            String msgId = root.path("msgId").asText("");
            String sender = root.path("senderStaffId").asText(root.path("senderId").asText(""));
            String content = root.path("text").path("content").asText("").trim();
            return new InboundNormalizedMessage(msgId, sender, content, null, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    public String buildMarkdownPayload(String title, String markdownText) {
        try {
            return objectMapper.writeValueAsString(Map.of(
                    "msgtype", "markdown",
                    "markdown", Map.of(
                            "title", title == null ? "MateOne" : title,
                            "text", markdownText == null ? "" : markdownText
                    )
            ));
        } catch (Exception e) {
            return "{}";
        }
    }
}
