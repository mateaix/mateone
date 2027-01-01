package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.publishing.CloudArtifactRevision;
import vip.mate.mateone.domain.publishing.CloudPublishedArtifact;
import vip.mate.mateone.domain.publishing.CloudPublishingRepository;
import vip.mate.mateone.domain.publishing.CollabRelaySession;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudArtifactRevisionMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudPublishedArtifactMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.CollabRelaySessionMapper;
import vip.mate.mateone.infrastructure.persistence.po.CloudArtifactRevisionPO;
import vip.mate.mateone.infrastructure.persistence.po.CloudPublishedArtifactPO;
import vip.mate.mateone.infrastructure.persistence.po.CollabRelaySessionPO;

import java.util.List;
import java.util.Optional;

@Repository
public class CloudPublishingRepositoryAdapter implements CloudPublishingRepository {

    private final CloudPublishedArtifactMapper artifactMapper;
    private final CloudArtifactRevisionMapper revisionMapper;
    private final CollabRelaySessionMapper relayMapper;

    public CloudPublishingRepositoryAdapter(
            CloudPublishedArtifactMapper artifactMapper,
            CloudArtifactRevisionMapper revisionMapper,
            CollabRelaySessionMapper relayMapper
    ) {
        this.artifactMapper = artifactMapper;
        this.revisionMapper = revisionMapper;
        this.relayMapper = relayMapper;
    }

    @Override
    public CloudPublishedArtifact saveArtifact(CloudPublishedArtifact artifact) {
        CloudPublishedArtifactPO po = toArtifactPO(artifact);
        if (artifactMapper.selectById(artifact.id()) == null) {
            artifactMapper.insert(po);
        } else {
            artifactMapper.updateById(po);
        }
        return artifact;
    }

    @Override
    public Optional<CloudPublishedArtifact> findArtifactById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(artifactMapper.selectById(id.trim()))
                .map(CloudPublishingRepositoryAdapter::toArtifactDomain);
    }

    @Override
    public Optional<CloudPublishedArtifact> findArtifactBySlug(String slug) {
        if (slug == null || slug.isBlank()) return Optional.empty();
        CloudPublishedArtifactPO po = artifactMapper.selectOne(new LambdaQueryWrapper<CloudPublishedArtifactPO>()
                .eq(CloudPublishedArtifactPO::getSlug, slug.trim())
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(CloudPublishingRepositoryAdapter::toArtifactDomain);
    }

    @Override
    public List<CloudPublishedArtifact> findArtifactsByOwner(String ownerAccountId) {
        return artifactMapper.selectList(new LambdaQueryWrapper<CloudPublishedArtifactPO>()
                        .eq(CloudPublishedArtifactPO::getOwnerAccountId, ownerAccountId)
                        .orderByDesc(CloudPublishedArtifactPO::getUpdatedAt))
                .stream()
                .map(CloudPublishingRepositoryAdapter::toArtifactDomain)
                .toList();
    }

    @Override
    public CloudArtifactRevision saveRevision(CloudArtifactRevision revision) {
        CloudArtifactRevisionPO po = toRevisionPO(revision);
        if (revisionMapper.selectById(revision.id()) == null) {
            revisionMapper.insert(po);
        } else {
            revisionMapper.updateById(po);
        }
        return revision;
    }

    @Override
    public List<CloudArtifactRevision> findRevisionsByArtifactId(String artifactId) {
        return revisionMapper.selectList(new LambdaQueryWrapper<CloudArtifactRevisionPO>()
                        .eq(CloudArtifactRevisionPO::getArtifactId, artifactId)
                        .orderByDesc(CloudArtifactRevisionPO::getRevisionNumber))
                .stream()
                .map(CloudPublishingRepositoryAdapter::toRevisionDomain)
                .toList();
    }

    @Override
    public Optional<CloudArtifactRevision> findRevision(String artifactId, int revisionNumber) {
        CloudArtifactRevisionPO po = revisionMapper.selectOne(new LambdaQueryWrapper<CloudArtifactRevisionPO>()
                .eq(CloudArtifactRevisionPO::getArtifactId, artifactId)
                .eq(CloudArtifactRevisionPO::getRevisionNumber, revisionNumber)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(CloudPublishingRepositoryAdapter::toRevisionDomain);
    }

    @Override
    public CollabRelaySession saveRelaySession(CollabRelaySession session) {
        CollabRelaySessionPO po = toRelayPO(session);
        if (relayMapper.selectById(session.id()) == null) {
            relayMapper.insert(po);
        } else {
            relayMapper.updateById(po);
        }
        return session;
    }

    @Override
    public Optional<CollabRelaySession> findRelaySessionById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(relayMapper.selectById(id.trim()))
                .map(CloudPublishingRepositoryAdapter::toRelayDomain);
    }

    @Override
    public Optional<CollabRelaySession> findRelaySessionByRoomId(String roomId) {
        if (roomId == null || roomId.isBlank()) return Optional.empty();
        CollabRelaySessionPO po = relayMapper.selectOne(new LambdaQueryWrapper<CollabRelaySessionPO>()
                .eq(CollabRelaySessionPO::getRoomId, roomId.trim())
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(CloudPublishingRepositoryAdapter::toRelayDomain);
    }

    @Override
    public List<CollabRelaySession> findRelaySessionsByOwner(String ownerAccountId) {
        return relayMapper.selectList(new LambdaQueryWrapper<CollabRelaySessionPO>()
                        .eq(CollabRelaySessionPO::getOwnerAccountId, ownerAccountId)
                        .orderByDesc(CollabRelaySessionPO::getUpdatedAt))
                .stream()
                .map(CloudPublishingRepositoryAdapter::toRelayDomain)
                .toList();
    }

    private static CloudPublishedArtifactPO toArtifactPO(CloudPublishedArtifact a) {
        CloudPublishedArtifactPO po = new CloudPublishedArtifactPO();
        po.setId(a.id());
        po.setOwnerAccountId(a.ownerAccountId());
        po.setTenantId(a.tenantId());
        po.setSlug(a.slug());
        po.setTitle(a.title());
        po.setSummary(a.summary());
        po.setContentType(a.contentType());
        po.setVisibility(a.visibility());
        po.setPasscodeHash(a.passcodeHash());
        po.setCurrentRevision(a.currentRevision());
        po.setContentSha256(a.contentSha256());
        po.setContentBody(a.contentBody());
        po.setViewCount(a.viewCount());
        po.setStatus(a.status());
        po.setCreatedAt(a.createdAt());
        po.setUpdatedAt(a.updatedAt());
        return po;
    }

    private static CloudPublishedArtifact toArtifactDomain(CloudPublishedArtifactPO po) {
        return new CloudPublishedArtifact(
                po.getId(), po.getOwnerAccountId(), po.getTenantId(), po.getSlug(), po.getTitle(),
                po.getSummary(), po.getContentType(), po.getVisibility(), po.getPasscodeHash(),
                po.getCurrentRevision(), po.getContentSha256(), po.getContentBody(), po.getViewCount(),
                po.getStatus(), po.getCreatedAt(), po.getUpdatedAt()
        );
    }

    private static CloudArtifactRevisionPO toRevisionPO(CloudArtifactRevision r) {
        CloudArtifactRevisionPO po = new CloudArtifactRevisionPO();
        po.setId(r.id());
        po.setArtifactId(r.artifactId());
        po.setRevisionNumber(r.revisionNumber());
        po.setContentType(r.contentType());
        po.setContentSha256(r.contentSha256());
        po.setContentBody(r.contentBody());
        po.setChangelog(r.changelog());
        po.setPublishedBy(r.publishedBy());
        po.setCreatedAt(r.createdAt());
        return po;
    }

    private static CloudArtifactRevision toRevisionDomain(CloudArtifactRevisionPO po) {
        return new CloudArtifactRevision(
                po.getId(), po.getArtifactId(), po.getRevisionNumber(), po.getContentType(),
                po.getContentSha256(), po.getContentBody(), po.getChangelog(), po.getPublishedBy(),
                po.getCreatedAt()
        );
    }

    private static CollabRelaySessionPO toRelayPO(CollabRelaySession s) {
        CollabRelaySessionPO po = new CollabRelaySessionPO();
        po.setId(s.id());
        po.setOwnerAccountId(s.ownerAccountId());
        po.setTenantId(s.tenantId());
        po.setDeviceId(s.deviceId());
        po.setRoomId(s.roomId());
        po.setRelayEndpoint(s.relayEndpoint());
        po.setE2eeKeyFingerprint(s.e2eeKeyFingerprint());
        po.setAllowGuests(s.allowGuests());
        po.setMaxPeers(s.maxPeers());
        po.setActivePeers(s.activePeers());
        po.setStatus(s.status());
        po.setExpiresAt(s.expiresAt());
        po.setLastHeartbeatAt(s.lastHeartbeatAt());
        po.setCreatedAt(s.createdAt());
        po.setUpdatedAt(s.updatedAt());
        return po;
    }

    private static CollabRelaySession toRelayDomain(CollabRelaySessionPO po) {
        return new CollabRelaySession(
                po.getId(), po.getOwnerAccountId(), po.getTenantId(), po.getDeviceId(), po.getRoomId(),
                po.getRelayEndpoint(), po.getE2eeKeyFingerprint(), po.isAllowGuests(), po.getMaxPeers(),
                po.getActivePeers(), po.getStatus(), po.getExpiresAt(), po.getLastHeartbeatAt(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
