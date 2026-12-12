package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.pr.AutoReviewProjection;
import vip.mate.mateone.domain.pr.GithubObservation;
import vip.mate.mateone.domain.pr.PrFollowupRepository;
import vip.mate.mateone.domain.pr.SessionPrRef;
import vip.mate.mateone.infrastructure.persistence.mapper.AutoReviewProjectionMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.GithubObservationMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.SessionPrRefMapper;
import vip.mate.mateone.infrastructure.persistence.po.AutoReviewProjectionPO;
import vip.mate.mateone.infrastructure.persistence.po.GithubObservationPO;
import vip.mate.mateone.infrastructure.persistence.po.SessionPrRefPO;

import java.util.List;
import java.util.Optional;

@Repository
public class PrFollowupRepositoryAdapter implements PrFollowupRepository {

    private final SessionPrRefMapper prRefMapper;
    private final GithubObservationMapper obsMapper;
    private final AutoReviewProjectionMapper autoReviewMapper;

    public PrFollowupRepositoryAdapter(
            SessionPrRefMapper prRefMapper,
            GithubObservationMapper obsMapper,
            AutoReviewProjectionMapper autoReviewMapper
    ) {
        this.prRefMapper = prRefMapper;
        this.obsMapper = obsMapper;
        this.autoReviewMapper = autoReviewMapper;
    }

    @Override
    public SessionPrRef savePrRef(SessionPrRef ref) {
        SessionPrRefPO po = new SessionPrRefPO();
        po.setId(ref.id());
        po.setSessionId(ref.sessionId());
        po.setProvider(ref.provider());
        po.setRepoSlug(ref.repoSlug());
        po.setPrNumber(ref.prNumber());
        po.setPrUrl(ref.prUrl());
        po.setState(ref.state());
        po.setCiStatus(ref.ciStatus());
        po.setMergeable(ref.mergeable());
        po.setLastCheckedAt(ref.lastCheckedAt());
        if (prRefMapper.selectById(ref.id()) == null) {
            prRefMapper.insert(po);
        } else {
            prRefMapper.updateById(po);
        }
        return ref;
    }

    @Override
    public Optional<SessionPrRef> findPrRefById(String id) {
        return Optional.ofNullable(prRefMapper.selectById(id)).map(PrFollowupRepositoryAdapter::toPrRefDomain);
    }

    @Override
    public List<SessionPrRef> findPrRefsBySessionId(String sessionId) {
        return prRefMapper.selectList(new LambdaQueryWrapper<SessionPrRefPO>()
                        .eq(SessionPrRefPO::getSessionId, sessionId)
                        .orderByDesc(SessionPrRefPO::getLastCheckedAt))
                .stream()
                .map(PrFollowupRepositoryAdapter::toPrRefDomain)
                .toList();
    }

    @Override
    public List<SessionPrRef> findPrRefsBySessionIds(List<String> sessionIds) {
        if (sessionIds == null || sessionIds.isEmpty()) {
            return List.of();
        }
        return prRefMapper.selectList(new LambdaQueryWrapper<SessionPrRefPO>()
                        .in(SessionPrRefPO::getSessionId, sessionIds)
                        .orderByDesc(SessionPrRefPO::getLastCheckedAt))
                .stream()
                .map(PrFollowupRepositoryAdapter::toPrRefDomain)
                .toList();
    }

    @Override
    public GithubObservation saveObservation(GithubObservation observation) {
        GithubObservationPO po = new GithubObservationPO();
        po.setId(observation.id());
        po.setPrRefId(observation.prRefId());
        po.setObservationType(observation.observationType());
        po.setPayloadJson(observation.payloadJson());
        po.setResolved(observation.resolved());
        po.setCreatedAt(observation.createdAt());
        if (obsMapper.selectById(observation.id()) == null) {
            obsMapper.insert(po);
        } else {
            obsMapper.updateById(po);
        }
        return observation;
    }

    @Override
    public Optional<GithubObservation> findObservationByIdAndPrRefId(String id, String prRefId) {
        GithubObservationPO po = obsMapper.selectOne(new LambdaQueryWrapper<GithubObservationPO>()
                .eq(GithubObservationPO::getId, id)
                .eq(GithubObservationPO::getPrRefId, prRefId));
        return Optional.ofNullable(po).map(PrFollowupRepositoryAdapter::toObsDomain);
    }

    @Override
    public List<GithubObservation> findObservationsByPrRefId(String prRefId) {
        return obsMapper.selectList(new LambdaQueryWrapper<GithubObservationPO>()
                        .eq(GithubObservationPO::getPrRefId, prRefId)
                        .orderByDesc(GithubObservationPO::getCreatedAt))
                .stream()
                .map(PrFollowupRepositoryAdapter::toObsDomain)
                .toList();
    }

    @Override
    public AutoReviewProjection saveAutoReviewProjection(AutoReviewProjection projection) {
        AutoReviewProjectionPO po = new AutoReviewProjectionPO();
        po.setId(projection.id());
        po.setSessionId(projection.sessionId());
        po.setPrRefId(projection.prRefId());
        po.setStatus(projection.status());
        po.setSummary(projection.summary());
        po.setUpdatedAt(projection.updatedAt());
        if (autoReviewMapper.selectById(projection.id()) == null) {
            autoReviewMapper.insert(po);
        } else {
            autoReviewMapper.updateById(po);
        }
        return projection;
    }

    @Override
    public Optional<AutoReviewProjection> findAutoReviewProjectionByPrRefId(String prRefId) {
        AutoReviewProjectionPO po = autoReviewMapper.selectOne(new LambdaQueryWrapper<AutoReviewProjectionPO>()
                .eq(AutoReviewProjectionPO::getPrRefId, prRefId)
                .orderByDesc(AutoReviewProjectionPO::getUpdatedAt)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(PrFollowupRepositoryAdapter::toAutoReviewDomain);
    }

    private static SessionPrRef toPrRefDomain(SessionPrRefPO po) {
        return new SessionPrRef(
                po.getId(), po.getSessionId(), po.getProvider(), po.getRepoSlug(),
                po.getPrNumber(), po.getPrUrl(), po.getState(), po.getCiStatus(),
                po.getMergeable(), po.getLastCheckedAt()
        );
    }

    private static GithubObservation toObsDomain(GithubObservationPO po) {
        return new GithubObservation(
                po.getId(), po.getPrRefId(), po.getObservationType(),
                po.getPayloadJson(), po.isResolved(), po.getCreatedAt()
        );
    }

    private static AutoReviewProjection toAutoReviewDomain(AutoReviewProjectionPO po) {
        return new AutoReviewProjection(
                po.getId(), po.getSessionId(), po.getPrRefId(),
                po.getStatus(), po.getSummary(), po.getUpdatedAt()
        );
    }
}
