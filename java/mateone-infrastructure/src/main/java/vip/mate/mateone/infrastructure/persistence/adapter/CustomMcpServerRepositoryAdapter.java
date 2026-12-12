package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.marketplace.CustomMcpServer;
import vip.mate.mateone.domain.marketplace.CustomMcpServerRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.CustomMcpServerMapper;
import vip.mate.mateone.infrastructure.persistence.po.CustomMcpServerPO;

import java.util.List;
import java.util.Optional;

@Repository
public class CustomMcpServerRepositoryAdapter implements CustomMcpServerRepository {

    private final CustomMcpServerMapper mapper;

    public CustomMcpServerRepositoryAdapter(CustomMcpServerMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public CustomMcpServer save(CustomMcpServer server) {
        CustomMcpServerPO po = toPO(server);
        if (mapper.selectById(server.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return server;
    }

    @Override
    public Optional<CustomMcpServer> findByIdAndAccountId(String id, String accountId) {
        CustomMcpServerPO po = mapper.selectOne(new LambdaQueryWrapper<CustomMcpServerPO>()
                .eq(CustomMcpServerPO::getId, id)
                .eq(CustomMcpServerPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(CustomMcpServerRepositoryAdapter::toDomain);
    }

    @Override
    public List<CustomMcpServer> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<CustomMcpServerPO>()
                        .eq(CustomMcpServerPO::getAccountId, accountId)
                        .orderByDesc(CustomMcpServerPO::getCreatedAt))
                .stream()
                .map(CustomMcpServerRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<CustomMcpServerPO>()
                .eq(CustomMcpServerPO::getId, id)
                .eq(CustomMcpServerPO::getAccountId, accountId));
    }

    private static CustomMcpServerPO toPO(CustomMcpServer s) {
        CustomMcpServerPO po = new CustomMcpServerPO();
        po.setId(s.id());
        po.setAccountId(s.accountId());
        po.setName(s.name());
        po.setTransport(s.transport());
        po.setEndpointOrCommand(s.endpointOrCommand());
        po.setEnvEncrypted(s.envEncrypted());
        po.setEnabled(s.enabled());
        po.setCreatedAt(s.createdAt());
        return po;
    }

    private static CustomMcpServer toDomain(CustomMcpServerPO po) {
        return new CustomMcpServer(
                po.getId(),
                po.getAccountId(),
                po.getName(),
                po.getTransport(),
                po.getEndpointOrCommand(),
                po.getEnvEncrypted(),
                po.isEnabled(),
                po.getCreatedAt()
        );
    }
}
