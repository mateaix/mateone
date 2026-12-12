package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.marketplace.PluginRecord;
import vip.mate.mateone.domain.marketplace.PluginRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.PluginMapper;
import vip.mate.mateone.infrastructure.persistence.po.PluginPO;

import java.util.List;
import java.util.Optional;

@Repository
public class PluginRepositoryAdapter implements PluginRepository {

    private final PluginMapper mapper;

    public PluginRepositoryAdapter(PluginMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public PluginRecord save(PluginRecord plugin) {
        PluginPO po = toPO(plugin);
        if (mapper.selectById(plugin.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return plugin;
    }

    @Override
    public Optional<PluginRecord> findById(String id) {
        return Optional.ofNullable(mapper.selectById(id)).map(PluginRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<PluginRecord> findByPluginId(String pluginId) {
        PluginPO po = mapper.selectOne(new LambdaQueryWrapper<PluginPO>()
                .eq(PluginPO::getPluginId, pluginId));
        return Optional.ofNullable(po).map(PluginRepositoryAdapter::toDomain);
    }

    @Override
    public List<PluginRecord> listAll() {
        return mapper.selectList(new LambdaQueryWrapper<PluginPO>()
                        .orderByDesc(PluginPO::getCreatedAt))
                .stream()
                .map(PluginRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteById(String id) {
        mapper.deleteById(id);
    }

    private static PluginPO toPO(PluginRecord p) {
        PluginPO po = new PluginPO();
        po.setId(p.id());
        po.setPluginId(p.pluginId());
        po.setName(p.name());
        po.setVersion(p.version());
        po.setSchemaVersion(p.schemaVersion());
        po.setManifestJson(p.manifestJson());
        po.setInstalledByAccountId(p.installedByAccountId());
        po.setEnabled(p.enabled());
        po.setCreatedAt(p.createdAt());
        return po;
    }

    private static PluginRecord toDomain(PluginPO po) {
        return new PluginRecord(
                po.getId(),
                po.getPluginId(),
                po.getName(),
                po.getVersion(),
                po.getSchemaVersion(),
                po.getManifestJson(),
                po.getInstalledByAccountId(),
                po.isEnabled(),
                po.getCreatedAt()
        );
    }
}
