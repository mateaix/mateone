package vip.mate.mateone.domain.workflow;

import java.util.List;
import java.util.Optional;

public interface WorkflowRepository {

    WorkflowDag saveDag(WorkflowDag dag);

    Optional<WorkflowDag> findDagByIdAndAccountId(String id, String accountId);

    List<WorkflowDag> findDagsByAccountId(String accountId);

    void deleteDagByIdAndAccountId(String id, String accountId);

    WorkflowRun saveRun(WorkflowRun run);

    Optional<WorkflowRun> findRunByIdAndAccountId(String id, String accountId);

    List<WorkflowRun> findRunsByDagIdAndAccountId(String dagId, String accountId);
}
