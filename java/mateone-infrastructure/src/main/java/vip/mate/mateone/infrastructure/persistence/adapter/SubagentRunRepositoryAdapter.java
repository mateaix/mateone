package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.session.SubagentRun;
import vip.mate.mateone.domain.session.SubagentRunRepository;
import vip.mate.mateone.domain.session.SubagentTranscriptEntry;
import vip.mate.mateone.infrastructure.persistence.mapper.SubagentRunMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.SubagentTranscriptEntryMapper;
import vip.mate.mateone.infrastructure.persistence.po.SubagentRunPO;
import vip.mate.mateone.infrastructure.persistence.po.SubagentTranscriptEntryPO;

import java.util.List;
import java.util.Optional;

@Repository
public class SubagentRunRepositoryAdapter implements SubagentRunRepository {

    private final SubagentRunMapper runMapper;
    private final SubagentTranscriptEntryMapper entryMapper;

    public SubagentRunRepositoryAdapter(
            SubagentRunMapper runMapper,
            SubagentTranscriptEntryMapper entryMapper
    ) {
        this.runMapper = runMapper;
        this.entryMapper = entryMapper;
    }

    @Override
    public SubagentRun saveRun(SubagentRun run) {
        SubagentRunPO po = new SubagentRunPO();
        po.setId(run.id());
        po.setParentSessionId(run.parentSessionId());
        po.setAccountId(run.accountId());
        po.setRole(run.role());
        po.setHarnessKind(run.harnessKind());
        po.setModelId(run.modelId());
        po.setPrompt(run.prompt());
        po.setStatus(run.status());
        po.setSummary(run.summary());
        po.setStartedAt(run.startedAt());
        po.setCompletedAt(run.completedAt());
        if (runMapper.selectById(run.id()) == null) {
            runMapper.insert(po);
        } else {
            runMapper.updateById(po);
        }
        return run;
    }

    @Override
    public Optional<SubagentRun> findRunByIdAndSessionId(String runId, String parentSessionId) {
        SubagentRunPO po = runMapper.selectOne(new LambdaQueryWrapper<SubagentRunPO>()
                .eq(SubagentRunPO::getId, runId)
                .eq(SubagentRunPO::getParentSessionId, parentSessionId));
        return Optional.ofNullable(po).map(SubagentRunRepositoryAdapter::toRunDomain);
    }

    @Override
    public List<SubagentRun> findRunsBySessionId(String parentSessionId) {
        return runMapper.selectList(new LambdaQueryWrapper<SubagentRunPO>()
                        .eq(SubagentRunPO::getParentSessionId, parentSessionId)
                        .orderByDesc(SubagentRunPO::getStartedAt))
                .stream()
                .map(SubagentRunRepositoryAdapter::toRunDomain)
                .toList();
    }

    @Override
    public SubagentTranscriptEntry saveTranscriptEntry(SubagentTranscriptEntry entry) {
        SubagentTranscriptEntryPO po = new SubagentTranscriptEntryPO();
        po.setId(entry.id());
        po.setRunId(entry.runId());
        po.setSeq(entry.seq());
        po.setRole(entry.role());
        po.setContent(entry.content());
        po.setToolName(entry.toolName());
        po.setCreatedAt(entry.createdAt());
        if (entryMapper.selectById(entry.id()) == null) {
            entryMapper.insert(po);
        } else {
            entryMapper.updateById(po);
        }
        return entry;
    }

    @Override
    public List<SubagentTranscriptEntry> findTranscriptByRunId(String runId) {
        return entryMapper.selectList(new LambdaQueryWrapper<SubagentTranscriptEntryPO>()
                        .eq(SubagentTranscriptEntryPO::getRunId, runId)
                        .orderByAsc(SubagentTranscriptEntryPO::getSeq))
                .stream()
                .map(po -> new SubagentTranscriptEntry(
                        po.getId(), po.getRunId(), po.getSeq(),
                        po.getRole(), po.getContent(), po.getToolName(), po.getCreatedAt()
                ))
                .toList();
    }

    private static SubagentRun toRunDomain(SubagentRunPO po) {
        return new SubagentRun(
                po.getId(), po.getParentSessionId(), po.getAccountId(),
                po.getRole(), po.getHarnessKind(), po.getModelId(),
                po.getPrompt(), po.getStatus(), po.getSummary(),
                po.getStartedAt(), po.getCompletedAt()
        );
    }
}
