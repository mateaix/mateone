package vip.mate.mateone.application.port;

import vip.mate.mateone.domain.im.ImBinding;

public interface ImTransportPort {

    record OutboundDeliveryResult(
            boolean delivered,
            String externalMessageId,
            String status,
            String detailJson
    ) {
    }

    record InboundNormalizedMessage(
            String externalMessageId,
            String senderId,
            String contentText,
            String attachmentsJson,
            String nextSyncCursor,
            String challengeResponse
    ) {
    }

    record ConnectionTestResult(
            boolean ok,
            String mode,
            String detail
    ) {
    }

    String platform();

    int maxMessageChars();

    OutboundDeliveryResult sendMessage(ImBinding binding, String text, String attachmentsJson);

    default OutboundDeliveryResult sendMessage(
            ImBinding binding,
            String decryptedCredentials,
            String text,
            String attachmentsJson
    ) {
        return sendMessage(binding, text, attachmentsJson);
    }

    default ConnectionTestResult testConnection(ImBinding binding, String decryptedCredentials) {
        boolean hasCreds = decryptedCredentials != null && !decryptedCredentials.isBlank();
        return new ConnectionTestResult(
                true,
                hasCreds ? "configured" : "simulated",
                hasCreds ? "Credentials stored (simulation adapter)" : "No credentials set; running in simulated mode"
        );
    }

    InboundNormalizedMessage normalizeWebhook(String rawPayloadJson);
}
