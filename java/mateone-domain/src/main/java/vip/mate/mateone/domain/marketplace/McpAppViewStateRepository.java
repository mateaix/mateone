package vip.mate.mateone.domain.marketplace;

import java.util.List;
import java.util.Optional;

public interface McpAppViewStateRepository {

    McpAppViewState save(McpAppViewState state);

    Optional<McpAppViewState> findBySessionPluginView(String sessionId, String pluginId, String viewKey);

    List<McpAppViewState> findBySessionId(String sessionId);
}
