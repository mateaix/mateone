package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.workflow.WorkflowDag;
import vip.mate.mateone.domain.workflow.WorkflowRepository;
import vip.mate.mateone.domain.workflow.WorkflowRun;
import vip.mate.mateone.infrastructure.persistence.mapper.WorkflowDagMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.WorkflowRunMapper;
import vip.mate.mateone.infrastructure.persistence.po.WorkflowDagPO;
import vip.mate.mateone.infrastructure.persistence.po.WorkflowRunPO;

import java.util.List;
import java.util.Optional;

@Repository
public class WorkflowRepositoryAdapter implements WorkflowRepository {

    private final WorkflowDagMapper dagMapper;
    private final WorkflowRunMapper runMapper;

    public WorkflowRepositoryAdapter(WorkflowDagMapper dagMapper, WorkflowRunMapper runMapper) {
        this.dagMapper = dagMapper;
        this.runMapper = runMapper;
    }

    @Override
    public WorkflowDag saveDag(WorkflowDag dag) {
        WorkflowDagPO po = new WorkflowDagPO();
        po.setId(dag.id());
        po.setTenantId(dag.tenantId());
        po.setAccountId(dag.accountId());
        po.setName(dag.name());
        po.setDescription(dag.description());
        po.setDefinitionJson(dag.definitionJson());
        po.setStatus(dag.status());
        po.setCreatedAt(dag.createdAt());
        po.setUpdatedAt(dag.updatedAt());
        if (dagMapper.selectById(dag.id()) == null) {
            dagMapper.insert(po);
        } else {
            dagMapper.updateById(po);
        }
        return dag;
    }

    @Override
    public Optional<WorkflowDag> findDagByIdAndAccountId(String id, String accountId) {
        WorkflowDagPO po = dagMapper.selectOne(new LambdaQueryWrapper<WorkflowDagPO>()
                .eq(WorkflowDagPO::getId, id)
                .eq(WorkflowDagPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(WorkflowRepositoryAdapter::toDag);
    }

    @Override
    public List<WorkflowDag> findDagsByAccountId(String accountId) {
        return dagMapper.selectList(new LambdaQueryWrapper<WorkflowDagPO>()
                        .eq(WorkflowDagPO::getAccountId, accountId)
                        .orderByDesc(WorkflowDagPO::getUpdatedAt))
                .stream()
                .map(WorkflowRepositoryAdapter::toDag)
                .toList();
    }

    @Override
    public void deleteDagByIdAndAccountId(String id, String accountId) {
        dagMapper.delete(new LambdaQueryWrapper<WorkflowDagPO>()
                .eq(WorkflowDagPO::getId, id)
                .eq(WorkflowDagPO::getAccountId, accountId));
    }

    @Override
    public WorkflowRun saveRun(WorkflowRun run) {
        WorkflowRunPO po = new WorkflowRunPO();
        po.setId(run.id());
        po.setDagId(run.dagId());
        po.setTenantId(run.tenantId());
        po.setAccountId(run.accountId());
        po.setStatus(run.status());
        po.setNodeStatesJson(run.nodeStatesJson());
        po.setCreatedAt(run.createdAt());
        po.setFinishedAt(run.finishedAt());
        if (runMapper.selectById(run.id()) == null) {
            runMapper.insert(po);
        } else {
            runMapper.updateById(po);
        }
        return run;
    }

    @Override
    public Optional<WorkflowRun> findRunByIdAndAccountId(String id, String accountId) {
        WorkflowRunPO po = runMapper.selectOne(new LambdaQueryWrapper<WorkflowRunPO>()
                .eq(WorkflowRunPO::getId, id)
                .eq(WorkflowRunPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(WorkflowRepositoryAdapter::toRun);
    }

    @Override
    public List<WorkflowRun> findRunsByDagIdAndAccountId(String dagId, String accountId) {
        return runMapper.selectList(new LambdaQueryWrapper<WorkflowRunPO>()
                        .eq(WorkflowRunPO::getDagId, dagId)
                        .eq(WorkflowRunPO::getAccountId, accountId)
                        .orderByDesc(WorkflowRunPO::getCreatedAt))
                .stream()
                .map(WorkflowRepositoryAdapter::toRun)
                .toList();
    }

    private static WorkflowDag toDag(WorkflowDagPO po) {
        return new WorkflowDag(
                po.getId(),
                po.getTenantId(),
                po.getAccountId(),
                po.getName(),
                po.getDescription(),
                po.getDefinitionJson(),
                po.getStatus(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }

    private static WorkflowRun toRun(WorkflowRunPO po) {
        return new WorkflowRun(
                po.getId(),
                po.getDagId(),
                po.getTenantId(),
                po.getAccountId(),
                po.getStatus(),
                po.getNodeStatesJson(),
                po.getCreatedAt(),
                po.getFinishedAt()
        );
    }
}
