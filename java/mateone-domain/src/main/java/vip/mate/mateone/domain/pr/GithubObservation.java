package vip.mate.mateone.domain.pr;

public record GithubObservation(
        String id,
        String prRefId,
        String observationType,
        String payloadJson,
        boolean resolved,
        long createdAt
) {
}
