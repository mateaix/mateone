package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.automation.Schedule;
import vip.mate.mateone.domain.automation.ScheduleRepository;
import vip.mate.mateone.domain.automation.ScheduleRun;
import vip.mate.mateone.infrastructure.persistence.mapper.ScheduleMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.ScheduleRunMapper;
import vip.mate.mateone.infrastructure.persistence.po.SchedulePO;
import vip.mate.mateone.infrastructure.persistence.po.ScheduleRunPO;

import java.util.List;
import java.util.Optional;

@Repository
public class ScheduleRepositoryAdapter implements ScheduleRepository {

    private final ScheduleMapper scheduleMapper;
    private final ScheduleRunMapper runMapper;

    public ScheduleRepositoryAdapter(ScheduleMapper scheduleMapper, ScheduleRunMapper runMapper) {
        this.scheduleMapper = scheduleMapper;
        this.runMapper = runMapper;
    }

    @Override
    public Schedule saveSchedule(Schedule s) {
        SchedulePO po = toPO(s);
        if (scheduleMapper.selectById(s.id()) == null) {
            scheduleMapper.insert(po);
        } else {
            scheduleMapper.updateById(po);
        }
        return s;
    }

    @Override
    public Optional<Schedule> findScheduleByIdAndAccountId(String id, String accountId) {
        SchedulePO po = scheduleMapper.selectOne(new LambdaQueryWrapper<SchedulePO>()
                .eq(SchedulePO::getId, id)
                .eq(SchedulePO::getAccountId, accountId));
        return Optional.ofNullable(po).map(ScheduleRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<Schedule> findScheduleByWebhookToken(String webhookToken) {
        SchedulePO po = scheduleMapper.selectOne(new LambdaQueryWrapper<SchedulePO>()
                .eq(SchedulePO::getWebhookToken, webhookToken));
        return Optional.ofNullable(po).map(ScheduleRepositoryAdapter::toDomain);
    }

    @Override
    public List<Schedule> findSchedulesByAccountId(String accountId) {
        return scheduleMapper.selectList(new LambdaQueryWrapper<SchedulePO>()
                        .eq(SchedulePO::getAccountId, accountId)
                        .orderByDesc(SchedulePO::getUpdatedAt))
                .stream()
                .map(ScheduleRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<Schedule> findDueActiveSchedules(long nowEpochMillis) {
        return scheduleMapper.selectList(new LambdaQueryWrapper<SchedulePO>()
                        .eq(SchedulePO::getStatus, "active")
                        .isNotNull(SchedulePO::getNextRunAt)
                        .le(SchedulePO::getNextRunAt, nowEpochMillis)
                        .orderByAsc(SchedulePO::getNextRunAt))
                .stream()
                .map(ScheduleRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteScheduleByIdAndAccountId(String id, String accountId) {
        scheduleMapper.delete(new LambdaQueryWrapper<SchedulePO>()
                .eq(SchedulePO::getId, id)
                .eq(SchedulePO::getAccountId, accountId));
    }

    @Override
    public ScheduleRun saveRun(ScheduleRun run) {
        ScheduleRunPO po = new ScheduleRunPO();
        po.setId(run.id());
        po.setScheduleId(run.scheduleId());
        po.setFireSource(run.fireSource());
        po.setStatus(run.status());
        po.setPhase(run.phase());
        po.setOutputSummary(run.outputSummary());
        po.setStartedAt(run.startedAt());
        po.setFinishedAt(run.finishedAt());
        if (runMapper.selectById(run.id()) == null) {
            runMapper.insert(po);
        } else {
            runMapper.updateById(po);
        }
        return run;
    }

    @Override
    public List<ScheduleRun> findRunsByScheduleId(String scheduleId) {
        return runMapper.selectList(new LambdaQueryWrapper<ScheduleRunPO>()
                        .eq(ScheduleRunPO::getScheduleId, scheduleId)
                        .orderByDesc(ScheduleRunPO::getStartedAt))
                .stream()
                .map(ScheduleRepositoryAdapter::toRunDomain)
                .toList();
    }

    @Override
    public List<ScheduleRun> findRecentRunsByAccountId(String accountId, int limit) {
        List<String> scheduleIds = scheduleMapper.selectList(new LambdaQueryWrapper<SchedulePO>()
                        .eq(SchedulePO::getAccountId, accountId))
                .stream()
                .map(SchedulePO::getId)
                .toList();
        if (scheduleIds.isEmpty()) {
            return List.of();
        }
        int safeLimit = Math.max(1, Math.min(limit, 500));
        return runMapper.selectList(new LambdaQueryWrapper<ScheduleRunPO>()
                        .in(ScheduleRunPO::getScheduleId, scheduleIds)
                        .orderByDesc(ScheduleRunPO::getStartedAt))
                .stream()
                .limit(safeLimit)
                .map(ScheduleRepositoryAdapter::toRunDomain)
                .toList();
    }

    @Override
    public Optional<String> findRunScheduleOwnerAccountId(String runId) {
        ScheduleRunPO run = runMapper.selectById(runId);
        if (run == null) {
            return Optional.empty();
        }
        SchedulePO schedule = scheduleMapper.selectById(run.getScheduleId());
        return Optional.ofNullable(schedule).map(SchedulePO::getAccountId);
    }

    @Override
    public Optional<ScheduleRun> findRunById(String runId) {
        ScheduleRunPO run = runMapper.selectById(runId);
        return Optional.ofNullable(run).map(ScheduleRepositoryAdapter::toRunDomain);
    }

    @Override
    public boolean deleteRunById(String runId) {
        return runMapper.deleteById(runId) > 0;
    }

    private static ScheduleRun toRunDomain(ScheduleRunPO po) {
        return new ScheduleRun(
                po.getId(), po.getScheduleId(), po.getFireSource(),
                po.getStatus(), po.getPhase(), po.getOutputSummary(),
                po.getStartedAt(), po.getFinishedAt()
        );
    }

    private static SchedulePO toPO(Schedule s) {
        SchedulePO po = new SchedulePO();
        po.setId(s.id());
        po.setAccountId(s.accountId());
        po.setName(s.name());
        po.setCronExpr(s.cronExpr());
        po.setAgentKind(s.agentKind());
        po.setExecutionMode(s.executionMode());
        po.setWorkspaceKind(s.workspaceKind());
        po.setWorkingDir(s.workingDir());
        po.setPromptOrCommand(s.promptOrCommand());
        po.setNotifyConfigJson(s.notifyConfigJson());
        po.setWebhookToken(s.webhookToken());
        po.setStatus(s.status());
        po.setNextRunAt(s.nextRunAt());
        po.setCreatedAt(s.createdAt());
        po.setUpdatedAt(s.updatedAt());
        return po;
    }

    private static Schedule toDomain(SchedulePO po) {
        return new Schedule(
                po.getId(), po.getAccountId(), po.getName(), po.getCronExpr(),
                po.getAgentKind(), po.getExecutionMode(), po.getWorkspaceKind(),
                po.getWorkingDir(), po.getPromptOrCommand(), po.getNotifyConfigJson(),
                po.getWebhookToken(), po.getStatus(), po.getNextRunAt(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
