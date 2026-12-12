package vip.mate.mateone.domain.session;

import java.util.List;

public interface TaskTagRepository {
    TaskTag save(TaskTag tag);

    List<TaskTag> findByAccountId(String accountId);

    void attachTagToSession(String sessionId, String tagId);

    List<TaskTag> findBySessionId(String sessionId);
}
