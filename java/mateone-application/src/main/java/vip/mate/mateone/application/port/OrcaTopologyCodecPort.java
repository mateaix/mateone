package vip.mate.mateone.application.port;

import java.util.List;

public interface OrcaTopologyCodecPort {

    record WorkerSpec(
            String name,
            String role,
            String harnessKind,
            String modelId,
            String worktreePath,
            String hostDeviceId
    ) {
    }

    record TopologySpec(
            String leadHarness,
            List<WorkerSpec> workers
    ) {
    }

    TopologySpec parseTopology(String topologyJson);
}
