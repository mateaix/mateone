package vip.mate.mateone.domain.session;

import java.util.List;

public interface AgentHandoffRepository {
    AgentHandoff save(AgentHandoff handoff);

    List<AgentHandoff> findBySessionId(String sessionId);
}
