package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.device.SshHost;
import vip.mate.mateone.domain.device.SshHostRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SshHostMapper;
import vip.mate.mateone.infrastructure.persistence.po.SshHostPO;

import java.util.List;
import java.util.Optional;

@Repository
public class SshHostRepositoryAdapter implements SshHostRepository {

    private final SshHostMapper mapper;

    public SshHostRepositoryAdapter(SshHostMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public SshHost save(SshHost h) {
        SshHostPO po = toPO(h);
        if (mapper.selectById(h.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return h;
    }

    @Override
    public List<SshHost> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<SshHostPO>()
                        .eq(SshHostPO::getAccountId, accountId)
                        .orderByDesc(SshHostPO::getCreatedAt))
                .stream()
                .map(SshHostRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<SshHost> findByIdAndAccountId(String id, String accountId) {
        SshHostPO po = mapper.selectOne(new LambdaQueryWrapper<SshHostPO>()
                .eq(SshHostPO::getId, id)
                .eq(SshHostPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(SshHostRepositoryAdapter::toDomain);
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<SshHostPO>()
                .eq(SshHostPO::getId, id)
                .eq(SshHostPO::getAccountId, accountId));
    }

    private static SshHostPO toPO(SshHost h) {
        SshHostPO po = new SshHostPO();
        po.setId(h.id());
        po.setAccountId(h.accountId());
        po.setAlias(h.alias());
        po.setHostname(h.hostname());
        po.setPort(h.port());
        po.setUsername(h.username());
        po.setAuthMethod(h.authMethod());
        po.setCredentialsEncrypted(h.credentialsEncrypted());
        po.setStatus(h.status());
        po.setLastConnectedAt(h.lastConnectedAt());
        po.setCreatedAt(h.createdAt());
        return po;
    }

    private static SshHost toDomain(SshHostPO po) {
        return new SshHost(
                po.getId(), po.getAccountId(), po.getAlias(), po.getHostname(),
                po.getPort(), po.getUsername(), po.getAuthMethod(),
                po.getCredentialsEncrypted(), po.getStatus(),
                po.getLastConnectedAt(), po.getCreatedAt()
        );
    }
}
