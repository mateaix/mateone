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

    List<HarnessDescriptor> listAvailableHarnesses();
}
