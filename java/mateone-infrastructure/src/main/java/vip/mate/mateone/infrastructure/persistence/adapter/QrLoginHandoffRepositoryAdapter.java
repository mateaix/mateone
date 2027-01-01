package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.identity.QrLoginHandoff;
import vip.mate.mateone.domain.identity.QrLoginHandoffRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.QrLoginHandoffMapper;
import vip.mate.mateone.infrastructure.persistence.po.QrLoginHandoffPO;

import java.util.Optional;

@Repository
public class QrLoginHandoffRepositoryAdapter implements QrLoginHandoffRepository {

    private final QrLoginHandoffMapper mapper;

    public QrLoginHandoffRepositoryAdapter(QrLoginHandoffMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public QrLoginHandoff save(QrLoginHandoff handoff) {
        QrLoginHandoffPO po = toPO(handoff);
        if (mapper.selectById(handoff.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return handoff;
    }

    @Override
    public Optional<QrLoginHandoff> findById(String id) {
        if (id == null || id.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(mapper.selectById(id.trim())).map(QrLoginHandoffRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<QrLoginHandoff> findByScanTokenHash(String scanTokenHash) {
        if (scanTokenHash == null || scanTokenHash.isBlank()) {
            return Optional.empty();
        }
        QrLoginHandoffPO po = mapper.selectOne(new LambdaQueryWrapper<QrLoginHandoffPO>()
                .eq(QrLoginHandoffPO::getScanTokenHash, scanTokenHash.trim())
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(QrLoginHandoffRepositoryAdapter::toDomain);
    }

    private static QrLoginHandoffPO toPO(QrLoginHandoff h) {
        QrLoginHandoffPO po = new QrLoginHandoffPO();
        po.setId(h.id());
        po.setCreatorAccountId(h.creatorAccountId());
        po.setApprovedAccountId(h.approvedAccountId());
        po.setScanTokenHash(h.scanTokenHash());
        po.setPollSecretHash(h.pollSecretHash());
        po.setStatus(h.status());
        po.setClaimerDeviceId(h.claimerDeviceId());
        po.setClaimerDeviceName(h.claimerDeviceName());
        po.setClaimerPlatform(h.claimerPlatform());
        po.setExpiresAt(h.expiresAt());
        po.setCreatedAt(h.createdAt());
        po.setUpdatedAt(h.updatedAt());
        return po;
    }

    private static QrLoginHandoff toDomain(QrLoginHandoffPO po) {
        return new QrLoginHandoff(
                po.getId(),
                po.getCreatorAccountId(),
                po.getApprovedAccountId(),
                po.getScanTokenHash(),
                po.getPollSecretHash(),
                po.getStatus(),
                po.getClaimerDeviceId(),
                po.getClaimerDeviceName(),
                po.getClaimerPlatform(),
                po.getExpiresAt(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }
}
