package vip.mate.mateone.domain.marketplace;

import java.util.List;
import java.util.Optional;

public interface PluginRepository {

    PluginRecord save(PluginRecord plugin);

    Optional<PluginRecord> findById(String id);

    Optional<PluginRecord> findByPluginId(String pluginId);

    List<PluginRecord> listAll();

    void deleteById(String id);
}
