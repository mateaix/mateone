package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.session.TaskTag;
import vip.mate.mateone.domain.session.TaskTagRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SessionTaskTagMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.TaskTagMapper;
import vip.mate.mateone.infrastructure.persistence.po.SessionTaskTagPO;
import vip.mate.mateone.infrastructure.persistence.po.TaskTagPO;

import java.util.List;

@Repository
public class TaskTagRepositoryAdapter implements TaskTagRepository {

    private final TaskTagMapper tagMapper;
    private final SessionTaskTagMapper linkMapper;

    public TaskTagRepositoryAdapter(TaskTagMapper tagMapper, SessionTaskTagMapper linkMapper) {
        this.tagMapper = tagMapper;
        this.linkMapper = linkMapper;
    }

    @Override
    public TaskTag save(TaskTag t) {
        TaskTagPO po = new TaskTagPO();
        po.setId(t.id());
        po.setAccountId(t.accountId());
        po.setName(t.name());
        po.setColor(t.color());
        po.setCreatedAt(t.createdAt());
        if (tagMapper.selectById(t.id()) == null) {
            tagMapper.insert(po);
        } else {
            tagMapper.updateById(po);
        }
        return t;
    }

    @Override
    public List<TaskTag> findByAccountId(String accountId) {
        return tagMapper.selectList(new LambdaQueryWrapper<TaskTagPO>()
                        .eq(TaskTagPO::getAccountId, accountId)
                        .orderByAsc(TaskTagPO::getName))
                .stream()
                .map(TaskTagRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void attachTagToSession(String sessionId, String tagId) {
        long existing = linkMapper.selectCount(new LambdaQueryWrapper<SessionTaskTagPO>()
                .eq(SessionTaskTagPO::getSessionId, sessionId)
                .eq(SessionTaskTagPO::getTagId, tagId));
        if (existing == 0) {
            SessionTaskTagPO link = new SessionTaskTagPO();
            link.setSessionId(sessionId);
            link.setTagId(tagId);
            linkMapper.insert(link);
        }
    }

    @Override
    public List<TaskTag> findBySessionId(String sessionId) {
        List<String> tagIds = linkMapper.selectList(new LambdaQueryWrapper<SessionTaskTagPO>()
                        .eq(SessionTaskTagPO::getSessionId, sessionId))
                .stream()
                .map(SessionTaskTagPO::getTagId)
                .toList();
        if (tagIds.isEmpty()) {
            return List.of();
        }
        return tagMapper.selectList(new LambdaQueryWrapper<TaskTagPO>()
                        .in(TaskTagPO::getId, tagIds))
                .stream()
                .map(TaskTagRepositoryAdapter::toDomain)
                .toList();
    }

    private static TaskTag toDomain(TaskTagPO po) {
        return new TaskTag(po.getId(), po.getAccountId(), po.getName(), po.getColor(), po.getCreatedAt());
    }
}
