package vip.mate.mateone.domain.device;

public record CloudComputer(
        String id,
        String accountId,
        String name,
        String region,
        String spec,
        String status,
        String endpointUrl,
        long createdAt
) {
}
