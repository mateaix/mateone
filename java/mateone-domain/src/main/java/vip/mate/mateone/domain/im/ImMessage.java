package vip.mate.mateone.domain.im;

public record ImMessage(
        String id,
        String bindingId,
        String direction,
        String externalMessageId,
        String senderId,
        String contentText,
        String attachmentsJson,
        String status,
        long createdAt
) {
}
