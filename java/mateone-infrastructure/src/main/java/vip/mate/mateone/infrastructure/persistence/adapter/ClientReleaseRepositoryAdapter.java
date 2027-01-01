package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.release.ClientRelease;
import vip.mate.mateone.domain.release.ClientReleaseRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.ClientReleaseMapper;
import vip.mate.mateone.infrastructure.persistence.po.ClientReleasePO;

import java.util.List;
import java.util.Optional;

@Repository
public class ClientReleaseRepositoryAdapter implements ClientReleaseRepository {

    private final ClientReleaseMapper mapper;

    public ClientReleaseRepositoryAdapter(ClientReleaseMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public ClientRelease save(ClientRelease release) {
        ClientReleasePO po = toPO(release);
        if (mapper.selectById(release.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return release;
    }

    @Override
    public Optional<ClientRelease> findById(String id) {
        if (id == null || id.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(mapper.selectById(id.trim())).map(ClientReleaseRepositoryAdapter::toDomain);
    }

    @Override
    public List<ClientRelease> findByChannel(String channel) {
        return mapper.selectList(new LambdaQueryWrapper<ClientReleasePO>()
                        .eq(ClientReleasePO::getChannel, channel)
                        .orderByDesc(ClientReleasePO::getPublishedAt))
                .stream()
                .map(ClientReleaseRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<ClientRelease> findPublishedByTarget(String channel, String targetOs, String targetArch) {
        return mapper.selectList(new LambdaQueryWrapper<ClientReleasePO>()
                        .eq(ClientReleasePO::getChannel, channel)
                        .eq(ClientReleasePO::getTargetOs, targetOs)
                        .eq(ClientReleasePO::getTargetArch, targetArch)
                        .eq(ClientReleasePO::isPublished, true)
                        .orderByDesc(ClientReleasePO::getPublishedAt))
                .stream()
                .map(ClientReleaseRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<ClientRelease> findAll() {
        return mapper.selectList(new LambdaQueryWrapper<ClientReleasePO>()
                        .orderByDesc(ClientReleasePO::getPublishedAt))
                .stream()
                .map(ClientReleaseRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteById(String id) {
        if (id != null && !id.isBlank()) {
            mapper.deleteById(id.trim());
        }
    }

    private static ClientReleasePO toPO(ClientRelease r) {
        ClientReleasePO po = new ClientReleasePO();
        po.setId(r.id());
        po.setVersion(r.version());
        po.setChannel(r.channel());
        po.setTargetOs(r.targetOs());
        po.setTargetArch(r.targetArch());
        po.setDownloadUrl(r.downloadUrl());
        po.setSignature(r.signature());
        po.setSha256(r.sha256());
        po.setReleaseNotes(r.releaseNotes());
        po.setMinSupportedVersion(r.minSupportedVersion());
        po.setMandatory(r.mandatory());
        po.setRolloutPercent(r.rolloutPercent());
        po.setPublished(r.published());
        po.setPublishedAt(r.publishedAt());
        po.setCreatedAt(r.createdAt());
        return po;
    }

    private static ClientRelease toDomain(ClientReleasePO po) {
        return new ClientRelease(
                po.getId(),
                po.getVersion(),
                po.getChannel(),
                po.getTargetOs(),
                po.getTargetArch(),
                po.getDownloadUrl(),
                po.getSignature(),
                po.getSha256(),
                po.getReleaseNotes(),
                po.getMinSupportedVersion(),
                po.isMandatory(),
                po.getRolloutPercent(),
                po.isPublished(),
                po.getPublishedAt(),
                po.getCreatedAt()
        );
    }
}
