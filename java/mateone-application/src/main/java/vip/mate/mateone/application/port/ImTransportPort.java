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

    String platform();

    int maxMessageChars();

    OutboundDeliveryResult sendMessage(ImBinding binding, String text, String attachmentsJson);

    InboundNormalizedMessage normalizeWebhook(String rawPayloadJson);
}
