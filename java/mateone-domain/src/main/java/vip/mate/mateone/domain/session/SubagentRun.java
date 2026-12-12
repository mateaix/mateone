package vip.mate.mateone.domain.session;

public record SubagentRun(
        String id,
        String parentSessionId,
        String accountId,
        String role,
        String harnessKind,
        String modelId,
        String prompt,
        String status,
        String summary,
        long startedAt,
        Long completedAt
) {
}
