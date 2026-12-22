package vip.mate.mateone.application.port;

/**
 * Pure port for executing offloaded compute jobs against real SSH hosts
 * or managed cloud sandbox endpoints.
 */
public interface ComputeOffloadExecutorPort {

    record ExecutionRequest(
            String jobId,
            String tenantId,
            String accountId,
            String targetType,
            String targetId,
            String targetLabel,
            String commandOrPrompt
    ) {
    }

    record ExecutionOutcome(
            String finalStatus,
            int progressPct,
            String stdoutPreview
    ) {
    }

    boolean supportsAsyncExecution(ExecutionRequest request);

    ExecutionOutcome execute(ExecutionRequest request);

    void cancel(String jobId);
}
