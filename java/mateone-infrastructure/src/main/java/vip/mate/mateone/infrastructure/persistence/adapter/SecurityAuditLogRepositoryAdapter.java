package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.security.SecurityAuditLog;
import vip.mate.mateone.domain.security.SecurityAuditLogRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SecurityAuditLogMapper;
import vip.mate.mateone.infrastructure.persistence.po.SecurityAuditLogPO;

import java.util.List;
import java.util.Optional;

@Repository
public class SecurityAuditLogRepositoryAdapter implements SecurityAuditLogRepository {

    private final SecurityAuditLogMapper mapper;

    public SecurityAuditLogRepositoryAdapter(SecurityAuditLogMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public SecurityAuditLog save(SecurityAuditLog log) {
        SecurityAuditLogPO po = new SecurityAuditLogPO();
        po.setId(log.id());
        po.setTenantId(log.tenantId());
        po.setAccountId(log.accountId());
        po.setAction(log.action());
        po.setResourceType(log.resourceType());
        po.setResourceId(log.resourceId());
        po.setOutcome(log.outcome());
        po.setDetailJson(log.detailJson());
        po.setPrevHash(log.prevHash());
        po.setEntryHash(log.entryHash());
        po.setCreatedAt(log.createdAt());
        mapper.insert(po);
        return log;
    }

    @Override
    public Optional<SecurityAuditLog> findLatestByTenantId(String tenantId) {
        List<SecurityAuditLog> ordered = findByTenantIdOrderByCreatedAtAsc(tenantId);
        if (ordered.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(ordered.get(ordered.size() - 1));
    }

    @Override
    public List<SecurityAuditLog> findByTenantIdOrderByCreatedAtAsc(String tenantId) {
        return mapper.selectList(new LambdaQueryWrapper<SecurityAuditLogPO>()
                        .eq(SecurityAuditLogPO::getTenantId, tenantId)
                        .orderByAsc(SecurityAuditLogPO::getCreatedAt)
                        .orderByAsc(SecurityAuditLogPO::getId))
                .stream()
                .map(SecurityAuditLogRepositoryAdapter::toDomain)
                .toList();
    }

    private static SecurityAuditLog toDomain(SecurityAuditLogPO po) {
        return new SecurityAuditLog(
                po.getId(),
                po.getTenantId(),
                po.getAccountId(),
                po.getAction(),
                po.getResourceType(),
                po.getResourceId(),
                po.getOutcome(),
                po.getDetailJson(),
                po.getPrevHash(),
                po.getEntryHash(),
                po.getCreatedAt()
        );
    }
}
