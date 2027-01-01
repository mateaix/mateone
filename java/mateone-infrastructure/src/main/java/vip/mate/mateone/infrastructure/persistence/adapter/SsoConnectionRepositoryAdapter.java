package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.identity.SsoConnection;
import vip.mate.mateone.domain.identity.SsoConnectionRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SsoConnectionMapper;
import vip.mate.mateone.infrastructure.persistence.po.SsoConnectionPO;

import java.util.List;
import java.util.Optional;

@Repository
public class SsoConnectionRepositoryAdapter implements SsoConnectionRepository {

    private final SsoConnectionMapper mapper;

    public SsoConnectionRepositoryAdapter(SsoConnectionMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public SsoConnection save(SsoConnection connection) {
        SsoConnectionPO po = toPO(connection);
        if (mapper.selectById(connection.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return connection;
    }

    @Override
    public Optional<SsoConnection> findById(String id) {
        if (id == null || id.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(mapper.selectById(id.trim())).map(SsoConnectionRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<SsoConnection> findByOrgSlug(String orgSlug) {
        if (orgSlug == null || orgSlug.isBlank()) {
            return Optional.empty();
        }
        SsoConnectionPO po = mapper.selectOne(new LambdaQueryWrapper<SsoConnectionPO>()
                .eq(SsoConnectionPO::getOrgSlug, orgSlug.trim())
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(SsoConnectionRepositoryAdapter::toDomain);
    }

    @Override
    public List<SsoConnection> findEnabledByEmailDomain(String emailDomain) {
        if (emailDomain == null || emailDomain.isBlank()) {
            return List.of();
        }
        return mapper.selectList(new LambdaQueryWrapper<SsoConnectionPO>()
                        .eq(SsoConnectionPO::getEmailDomain, emailDomain.trim())
                        .eq(SsoConnectionPO::isEnabled, true)
                        .orderByAsc(SsoConnectionPO::getDisplayName))
                .stream()
                .map(SsoConnectionRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<SsoConnection> findAll() {
        return mapper.selectList(new LambdaQueryWrapper<SsoConnectionPO>()
                        .orderByAsc(SsoConnectionPO::getOrgSlug))
                .stream()
                .map(SsoConnectionRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteById(String id) {
        if (id != null && !id.isBlank()) {
            mapper.deleteById(id.trim());
        }
    }

    private static SsoConnectionPO toPO(SsoConnection c) {
        SsoConnectionPO po = new SsoConnectionPO();
        po.setId(c.id());
        po.setTenantId(c.tenantId());
        po.setOrgSlug(c.orgSlug());
        po.setEmailDomain(c.emailDomain());
        po.setProviderType(c.providerType());
        po.setDisplayName(c.displayName());
        po.setIssuerUrl(c.issuerUrl());
        po.setAuthorizationUrl(c.authorizationUrl());
        po.setClientId(c.clientId());
        po.setRegion(c.region());
        po.setEnabled(c.enabled());
        po.setCreatedAt(c.createdAt());
        po.setUpdatedAt(c.updatedAt());
        return po;
    }

    private static SsoConnection toDomain(SsoConnectionPO po) {
        return new SsoConnection(
                po.getId(),
                po.getTenantId(),
                po.getOrgSlug(),
                po.getEmailDomain(),
                po.getProviderType(),
                po.getDisplayName(),
                po.getIssuerUrl(),
                po.getAuthorizationUrl(),
                po.getClientId(),
                po.getRegion(),
                po.isEnabled(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }
}
