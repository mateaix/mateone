package vip.mate.mateone.infrastructure.im;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

@Component
public class IMessageAdapter implements ImTransportPort {

    private final ObjectMapper objectMapper;

    public IMessageAdapter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public String platform() {
        return "imessage";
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
        boolean liveMode = isLiveRequested(decryptedCredentials);
        String recipient = binding.externalChannelId() == null ? "" : binding.externalChannelId().trim();
        String msgId = "imsg_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);

        if (!liveMode || !isMacOs() || recipient.isBlank()) {
            try {
                String json = objectMapper.writeValueAsString(Map.of(
                        "protocol", "imessage-applescript-v1",
                        "recipient", recipient,
                        "text", text == null ? "" : text
                ));
                return new OutboundDeliveryResult(true, msgId, "simulated", json);
            } catch (Exception e) {
                return new OutboundDeliveryResult(true, msgId, "simulated", "{}");
            }
        }

        try {
            String safeText = (text == null ? "" : text)
                    .replace("\\", "\\\\")
                    .replace("\"", "\\\"");
            String safeRecipient = recipient.replace("\\", "\\\\").replace("\"", "\\\"");
            String script = "tell application \"Messages\"\n"
                    + "set targetService to 1st account whose service type = iMessage\n"
                    + "set targetBuddy to participant \"" + safeRecipient + "\" of targetService\n"
                    + "send \"" + safeText + "\" to targetBuddy\n"
                    + "end tell";
            Process proc = new ProcessBuilder("osascript", "-e", script)
                    .redirectErrorStream(true)
                    .start();
            boolean finished = proc.waitFor(8, TimeUnit.SECONDS);
            String out = new String(proc.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            boolean ok = finished && proc.exitValue() == 0;
            return new OutboundDeliveryResult(ok, msgId, ok ? "delivered" : "failed", out.isBlank() ? "{}" : out);
        } catch (Exception ex) {
            return new OutboundDeliveryResult(false, null, "failed", ex.getMessage() == null ? "{}" : ex.getMessage());
        }
    }

    @Override
    public ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        if (!isMacOs()) {
            return new ConnectionTestResult(true, "simulated", "iMessage live AppleScript requires macOS host; using simulated mode");
        }
        String mode = isLiveRequested(decryptedCredentials) ? "live-macos" : "ready";
        return new ConnectionTestResult(true, mode, "macOS Messages.app bridge available for recipient " + binding.externalChannelId());
    }

    @Override
    public InboundNormalizedMessage normalizeWebhook(String rawPayloadJson) {
        try {
            JsonNode root = objectMapper.readTree(rawPayloadJson);
            String msgId = root.path("guid").asText(root.path("id").asText(""));
            String sender = root.path("handle").asText(root.path("sender").asText(""));
            String content = root.path("text").asText("");
            return new InboundNormalizedMessage(msgId, sender, content, null, null, null);
        } catch (Exception e) {
            return new InboundNormalizedMessage(null, null, rawPayloadJson, null, null, null);
        }
    }

    private boolean isMacOs() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("mac");
    }

    private boolean isLiveRequested(String creds) {
        if (creds == null || creds.isBlank()) return false;
        String trimmed = creds.trim();
        if ("live".equalsIgnoreCase(trimmed)) return true;
        if (trimmed.startsWith("{")) {
            try {
                JsonNode n = objectMapper.readTree(trimmed);
                return "live".equalsIgnoreCase(n.path("mode").asText(""));
            } catch (Exception ignored) {
                return false;
            }
        }
        return false;
    }
}
