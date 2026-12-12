package vip.mate.mateone.application.port;

import java.util.List;

public interface AgentHarnessPort {
    record HarnessDescriptor(
            String id,
            String name,
            String engine,
            boolean supportsWorktrees,
            boolean supportsCrossHarnessHandoff,
            String status
    ) {
    }

    record TurnExecutionRequest(
            String sessionId,
            String harnessKind,
            String modelId,
            String prompt,
            String cwd
    ) {
    }

    record TurnExecutionResult(
            String turnId,
            String harnessKind,
            String replyText,
            long inputTokens,
            long outputTokens,
            String engine
    ) {
    }

    List<HarnessDescriptor> listAvailableHarnesses();

    TurnExecutionResult executeTurn(TurnExecutionRequest request);
}
