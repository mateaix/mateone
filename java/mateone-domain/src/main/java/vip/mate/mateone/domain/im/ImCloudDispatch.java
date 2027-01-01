package vip.mate.mateone.domain.im;

public record ImCloudDispatch(
        String id,
        String platform,
        String externalChatId,
        String externalMessageId,
        String externalSenderId,
        String resolvedAccountId,
        String targetDeviceId,
        String deviceCommandId,
        String dispatchType,
        String status,
        String promptPreview,
        String detail,
        long createdAt
) {
}
