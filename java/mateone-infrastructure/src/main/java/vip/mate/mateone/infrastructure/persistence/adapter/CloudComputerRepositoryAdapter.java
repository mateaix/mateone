package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.device.CloudComputer;
import vip.mate.mateone.domain.device.CloudComputerRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.CloudComputerMapper;
import vip.mate.mateone.infrastructure.persistence.po.CloudComputerPO;

import java.util.List;
import java.util.Optional;

@Repository
public class CloudComputerRepositoryAdapter implements CloudComputerRepository {

    private final CloudComputerMapper mapper;

    public CloudComputerRepositoryAdapter(CloudComputerMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public CloudComputer save(CloudComputer c) {
        CloudComputerPO po = toPO(c);
        if (mapper.selectById(c.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return c;
    }

    @Override
    public List<CloudComputer> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<CloudComputerPO>()
                        .eq(CloudComputerPO::getAccountId, accountId)
                        .orderByDesc(CloudComputerPO::getCreatedAt))
                .stream()
                .map(CloudComputerRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<CloudComputer> findByIdAndAccountId(String id, String accountId) {
        CloudComputerPO po = mapper.selectOne(new LambdaQueryWrapper<CloudComputerPO>()
                .eq(CloudComputerPO::getId, id)
                .eq(CloudComputerPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(CloudComputerRepositoryAdapter::toDomain);
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<CloudComputerPO>()
                .eq(CloudComputerPO::getId, id)
                .eq(CloudComputerPO::getAccountId, accountId));
    }

    private static CloudComputerPO toPO(CloudComputer c) {
        CloudComputerPO po = new CloudComputerPO();
        po.setId(c.id());
        po.setAccountId(c.accountId());
        po.setName(c.name());
        po.setRegion(c.region());
        po.setSpec(c.spec());
        po.setStatus(c.status());
        po.setEndpointUrl(c.endpointUrl());
        po.setCreatedAt(c.createdAt());
        return po;
    }

    private static CloudComputer toDomain(CloudComputerPO po) {
        return new CloudComputer(
                po.getId(), po.getAccountId(), po.getName(), po.getRegion(),
                po.getSpec(), po.getStatus(), po.getEndpointUrl(), po.getCreatedAt()
        );
    }
}
