package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.orca.OrcaRepository;
import vip.mate.mateone.domain.orca.OrcaSavedTeam;
import vip.mate.mateone.domain.orca.OrcaTeam;
import vip.mate.mateone.domain.orca.OrcaWorker;
import vip.mate.mateone.domain.orca.ReviewStartReceipt;
import vip.mate.mateone.infrastructure.persistence.mapper.OrcaSavedTeamMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.OrcaTeamMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.OrcaWorkerMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.ReviewStartReceiptMapper;
import vip.mate.mateone.infrastructure.persistence.po.OrcaSavedTeamPO;
import vip.mate.mateone.infrastructure.persistence.po.OrcaTeamPO;
import vip.mate.mateone.infrastructure.persistence.po.OrcaWorkerPO;
import vip.mate.mateone.infrastructure.persistence.po.ReviewStartReceiptPO;

import java.util.List;
import java.util.Optional;

@Repository
public class OrcaRepositoryAdapter implements OrcaRepository {

    private final OrcaTeamMapper teamMapper;
    private final OrcaWorkerMapper workerMapper;
    private final ReviewStartReceiptMapper receiptMapper;
    private final OrcaSavedTeamMapper savedTeamMapper;

    public OrcaRepositoryAdapter(
            OrcaTeamMapper teamMapper,
            OrcaWorkerMapper workerMapper,
            ReviewStartReceiptMapper receiptMapper,
            OrcaSavedTeamMapper savedTeamMapper
    ) {
        this.teamMapper = teamMapper;
        this.workerMapper = workerMapper;
        this.receiptMapper = receiptMapper;
        this.savedTeamMapper = savedTeamMapper;
    }

    @Override
    public OrcaTeam saveTeam(OrcaTeam team) {
        OrcaTeamPO po = toTeamPO(team);
        if (teamMapper.selectById(team.id()) == null) {
            teamMapper.insert(po);
        } else {
            teamMapper.updateById(po);
        }
        return team;
    }

    @Override
    public Optional<OrcaTeam> findTeamByIdAndAccountId(String teamId, String accountId) {
        OrcaTeamPO po = teamMapper.selectOne(new LambdaQueryWrapper<OrcaTeamPO>()
                .eq(OrcaTeamPO::getId, teamId)
                .eq(OrcaTeamPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(OrcaRepositoryAdapter::toTeamDomain);
    }

    @Override
    public List<OrcaTeam> findTeamsByAccountId(String accountId, String sessionId) {
        LambdaQueryWrapper<OrcaTeamPO> wrapper = new LambdaQueryWrapper<OrcaTeamPO>()
                .eq(OrcaTeamPO::getAccountId, accountId);
        if (sessionId != null && !sessionId.isBlank()) {
            wrapper.eq(OrcaTeamPO::getSessionId, sessionId);
        }
        wrapper.orderByDesc(OrcaTeamPO::getUpdatedAt);
        return teamMapper.selectList(wrapper).stream()
                .map(OrcaRepositoryAdapter::toTeamDomain)
                .toList();
    }

    @Override
    public OrcaWorker saveWorker(OrcaWorker worker) {
        OrcaWorkerPO po = toWorkerPO(worker);
        if (workerMapper.selectById(worker.id()) == null) {
            workerMapper.insert(po);
        } else {
            workerMapper.updateById(po);
        }
        return worker;
    }

    @Override
    public Optional<OrcaWorker> findWorkerByIdAndTeamId(String workerId, String teamId) {
        OrcaWorkerPO po = workerMapper.selectOne(new LambdaQueryWrapper<OrcaWorkerPO>()
                .eq(OrcaWorkerPO::getId, workerId)
                .eq(OrcaWorkerPO::getTeamId, teamId));
        return Optional.ofNullable(po).map(OrcaRepositoryAdapter::toWorkerDomain);
    }

    @Override
    public List<OrcaWorker> findWorkersByTeamId(String teamId) {
        return workerMapper.selectList(new LambdaQueryWrapper<OrcaWorkerPO>()
                        .eq(OrcaWorkerPO::getTeamId, teamId)
                        .orderByAsc(OrcaWorkerPO::getCreatedAt))
                .stream()
                .map(OrcaRepositoryAdapter::toWorkerDomain)
                .toList();
    }

    @Override
    public ReviewStartReceipt saveReviewStartReceipt(ReviewStartReceipt receipt) {
        ReviewStartReceiptPO po = new ReviewStartReceiptPO();
        po.setId(receipt.id());
        po.setSessionId(receipt.sessionId());
        po.setReviewerWorkerId(receipt.reviewerWorkerId());
        po.setStatus(receipt.status());
        po.setCreatedAt(receipt.createdAt());
        if (receiptMapper.selectById(receipt.id()) == null) {
            receiptMapper.insert(po);
        } else {
            receiptMapper.updateById(po);
        }
        return receipt;
    }

    @Override
    public List<ReviewStartReceipt> findReviewStartReceiptsBySessionId(String sessionId) {
        return receiptMapper.selectList(new LambdaQueryWrapper<ReviewStartReceiptPO>()
                        .eq(ReviewStartReceiptPO::getSessionId, sessionId)
                        .orderByDesc(ReviewStartReceiptPO::getCreatedAt))
                .stream()
                .map(po -> new ReviewStartReceipt(
                        po.getId(), po.getSessionId(), po.getReviewerWorkerId(), po.getStatus(), po.getCreatedAt()
                ))
                .toList();
    }

    @Override
    public OrcaSavedTeam saveSavedTeam(OrcaSavedTeam savedTeam) {
        OrcaSavedTeamPO po = new OrcaSavedTeamPO();
        po.setId(savedTeam.id());
        po.setAccountId(savedTeam.accountId());
        po.setName(savedTeam.name());
        po.setTopologyJson(savedTeam.topologyJson());
        po.setCreatedAt(savedTeam.createdAt());
        if (savedTeamMapper.selectById(savedTeam.id()) == null) {
            savedTeamMapper.insert(po);
        } else {
            savedTeamMapper.updateById(po);
        }
        return savedTeam;
    }

    @Override
    public Optional<OrcaSavedTeam> findSavedTeamByIdAndAccountId(String id, String accountId) {
        OrcaSavedTeamPO po = savedTeamMapper.selectOne(new LambdaQueryWrapper<OrcaSavedTeamPO>()
                .eq(OrcaSavedTeamPO::getId, id)
                .eq(OrcaSavedTeamPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(OrcaRepositoryAdapter::toSavedTeamDomain);
    }

    @Override
    public List<OrcaSavedTeam> findSavedTeamsByAccountId(String accountId) {
        return savedTeamMapper.selectList(new LambdaQueryWrapper<OrcaSavedTeamPO>()
                        .eq(OrcaSavedTeamPO::getAccountId, accountId)
                        .orderByDesc(OrcaSavedTeamPO::getCreatedAt))
                .stream()
                .map(OrcaRepositoryAdapter::toSavedTeamDomain)
                .toList();
    }

    @Override
    public void deleteSavedTeamByIdAndAccountId(String id, String accountId) {
        savedTeamMapper.delete(new LambdaQueryWrapper<OrcaSavedTeamPO>()
                .eq(OrcaSavedTeamPO::getId, id)
                .eq(OrcaSavedTeamPO::getAccountId, accountId));
    }

    private static OrcaSavedTeam toSavedTeamDomain(OrcaSavedTeamPO po) {
        return new OrcaSavedTeam(
                po.getId(), po.getAccountId(), po.getName(), po.getTopologyJson(), po.getCreatedAt()
        );
    }

    private static OrcaTeamPO toTeamPO(OrcaTeam t) {
        OrcaTeamPO po = new OrcaTeamPO();
        po.setId(t.id());
        po.setSessionId(t.sessionId());
        po.setAccountId(t.accountId());
        po.setTitle(t.title());
        po.setLeadHarness(t.leadHarness());
        po.setStatus(t.status());
        po.setCreatedAt(t.createdAt());
        po.setUpdatedAt(t.updatedAt());
        return po;
    }

    private static OrcaTeam toTeamDomain(OrcaTeamPO po) {
        return new OrcaTeam(
                po.getId(), po.getSessionId(), po.getAccountId(),
                po.getTitle(), po.getLeadHarness(), po.getStatus(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }

    private static OrcaWorkerPO toWorkerPO(OrcaWorker w) {
        OrcaWorkerPO po = new OrcaWorkerPO();
        po.setId(w.id());
        po.setTeamId(w.teamId());
        po.setName(w.name());
        po.setRole(w.role());
        po.setHarnessKind(w.harnessKind());
        po.setModelId(w.modelId());
        po.setWorktreePath(w.worktreePath());
        po.setHostDeviceId(w.hostDeviceId());
        po.setStatus(w.status());
        po.setAttentionAckAt(w.attentionAckAt());
        po.setLastReportText(w.lastReportText());
        po.setCreatedAt(w.createdAt());
        po.setUpdatedAt(w.updatedAt());
        return po;
    }

    private static OrcaWorker toWorkerDomain(OrcaWorkerPO po) {
        return new OrcaWorker(
                po.getId(), po.getTeamId(), po.getName(), po.getRole(),
                po.getHarnessKind(), po.getModelId(), po.getWorktreePath(), po.getHostDeviceId(),
                po.getStatus(), po.getAttentionAckAt(), po.getLastReportText(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
