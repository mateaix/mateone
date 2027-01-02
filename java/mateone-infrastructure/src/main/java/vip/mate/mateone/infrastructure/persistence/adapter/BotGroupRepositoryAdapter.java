package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.bot.BotGroup;
import vip.mate.mateone.domain.bot.BotGroupMember;
import vip.mate.mateone.domain.bot.BotGroupMessage;
import vip.mate.mateone.domain.bot.BotGroupPlan;
import vip.mate.mateone.domain.bot.BotGroupPlanStep;
import vip.mate.mateone.domain.bot.BotGroupRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.BotGroupMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BotGroupMemberMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BotGroupMessageMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BotGroupPlanMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BotGroupPlanStepMapper;
import vip.mate.mateone.infrastructure.persistence.po.BotGroupMemberPO;
import vip.mate.mateone.infrastructure.persistence.po.BotGroupMessagePO;
import vip.mate.mateone.infrastructure.persistence.po.BotGroupPO;
import vip.mate.mateone.infrastructure.persistence.po.BotGroupPlanPO;
import vip.mate.mateone.infrastructure.persistence.po.BotGroupPlanStepPO;

import java.util.List;
import java.util.Optional;

@Repository
public class BotGroupRepositoryAdapter implements BotGroupRepository {

    private final BotGroupMapper groupMapper;
    private final BotGroupMemberMapper memberMapper;
    private final BotGroupMessageMapper messageMapper;
    private final BotGroupPlanMapper planMapper;
    private final BotGroupPlanStepMapper stepMapper;

    public BotGroupRepositoryAdapter(
            BotGroupMapper groupMapper,
            BotGroupMemberMapper memberMapper,
            BotGroupMessageMapper messageMapper,
            BotGroupPlanMapper planMapper,
            BotGroupPlanStepMapper stepMapper
    ) {
        this.groupMapper = groupMapper;
        this.memberMapper = memberMapper;
        this.messageMapper = messageMapper;
        this.planMapper = planMapper;
        this.stepMapper = stepMapper;
    }

    @Override
    public BotGroup saveGroup(BotGroup g) {
        BotGroupPO po = new BotGroupPO();
        po.setId(g.id());
        po.setAccountId(g.accountId());
        po.setName(g.name());
        po.setDescription(g.description());
        po.setCreatedAt(g.createdAt());
        po.setUpdatedAt(g.updatedAt());
        if (groupMapper.selectById(g.id()) == null) {
            groupMapper.insert(po);
        } else {
            groupMapper.updateById(po);
        }
        return g;
    }

    @Override
    public List<BotGroup> findGroupsByAccountId(String accountId) {
        return groupMapper.selectList(new LambdaQueryWrapper<BotGroupPO>()
                        .eq(BotGroupPO::getAccountId, accountId)
                        .orderByDesc(BotGroupPO::getUpdatedAt))
                .stream()
                .map(BotGroupRepositoryAdapter::toGroup)
                .toList();
    }

    @Override
    public Optional<BotGroup> findGroupByIdAndAccountId(String groupId, String accountId) {
        BotGroupPO po = groupMapper.selectOne(new LambdaQueryWrapper<BotGroupPO>()
                .eq(BotGroupPO::getId, groupId)
                .eq(BotGroupPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(BotGroupRepositoryAdapter::toGroup);
    }

    @Override
    public void deleteGroup(String groupId, String accountId) {
        groupMapper.delete(new LambdaQueryWrapper<BotGroupPO>()
                .eq(BotGroupPO::getId, groupId)
                .eq(BotGroupPO::getAccountId, accountId));
    }

    @Override
    public BotGroupMember addMember(BotGroupMember m) {
        long existing = memberMapper.selectCount(new LambdaQueryWrapper<BotGroupMemberPO>()
                .eq(BotGroupMemberPO::getGroupId, m.groupId())
                .eq(BotGroupMemberPO::getBotId, m.botId()));
        if (existing == 0) {
            BotGroupMemberPO po = new BotGroupMemberPO();
            po.setGroupId(m.groupId());
            po.setBotId(m.botId());
            po.setRole(m.role());
            po.setJoinedAt(m.joinedAt());
            memberMapper.insert(po);
        }
        return m;
    }

    @Override
    public List<BotGroupMember> listMembers(String groupId) {
        return memberMapper.selectList(new LambdaQueryWrapper<BotGroupMemberPO>()
                        .eq(BotGroupMemberPO::getGroupId, groupId)
                        .orderByAsc(BotGroupMemberPO::getJoinedAt))
                .stream()
                .map(po -> new BotGroupMember(po.getGroupId(), po.getBotId(), po.getRole(), po.getJoinedAt()))
                .toList();
    }

    @Override
    public boolean removeMember(String groupId, String botId) {
        return memberMapper.delete(new LambdaQueryWrapper<BotGroupMemberPO>()
                .eq(BotGroupMemberPO::getGroupId, groupId)
                .eq(BotGroupMemberPO::getBotId, botId)) > 0;
    }

    @Override
    public BotGroupMessage saveMessage(BotGroupMessage m) {
        BotGroupMessagePO po = new BotGroupMessagePO();
        po.setId(m.id());
        po.setGroupId(m.groupId());
        po.setThreadRootId(m.threadRootId());
        po.setSenderType(m.senderType());
        po.setSenderId(m.senderId());
        po.setContentText(m.contentText());
        po.setMetadataJson(m.metadataJson());
        po.setCreatedAt(m.createdAt());
        messageMapper.insert(po);
        return m;
    }

    @Override
    public List<BotGroupMessage> listMessages(String groupId) {
        return messageMapper.selectList(new LambdaQueryWrapper<BotGroupMessagePO>()
                        .eq(BotGroupMessagePO::getGroupId, groupId)
                        .orderByAsc(BotGroupMessagePO::getCreatedAt))
                .stream()
                .map(BotGroupRepositoryAdapter::toMessage)
                .toList();
    }

    @Override
    public List<BotGroupMessage> listThreadMessages(String groupId, String threadRootId) {
        return messageMapper.selectList(new LambdaQueryWrapper<BotGroupMessagePO>()
                        .eq(BotGroupMessagePO::getGroupId, groupId)
                        .eq(BotGroupMessagePO::getThreadRootId, threadRootId)
                        .orderByAsc(BotGroupMessagePO::getCreatedAt))
                .stream()
                .map(BotGroupRepositoryAdapter::toMessage)
                .toList();
    }

    @Override
    public BotGroupPlan savePlan(BotGroupPlan p) {
        BotGroupPlanPO po = new BotGroupPlanPO();
        po.setId(p.id());
        po.setGroupId(p.groupId());
        po.setTitle(p.title());
        po.setStatus(p.status());
        po.setCreatedAt(p.createdAt());
        if (planMapper.selectById(p.id()) == null) {
            planMapper.insert(po);
        } else {
            planMapper.updateById(po);
        }
        return p;
    }

    @Override
    public List<BotGroupPlan> listPlans(String groupId) {
        return planMapper.selectList(new LambdaQueryWrapper<BotGroupPlanPO>()
                        .eq(BotGroupPlanPO::getGroupId, groupId)
                        .orderByDesc(BotGroupPlanPO::getCreatedAt))
                .stream()
                .map(po -> new BotGroupPlan(po.getId(), po.getGroupId(), po.getTitle(), po.getStatus(), po.getCreatedAt()))
                .toList();
    }

    @Override
    public BotGroupPlanStep savePlanStep(BotGroupPlanStep s) {
        BotGroupPlanStepPO po = new BotGroupPlanStepPO();
        po.setId(s.id());
        po.setPlanId(s.planId());
        po.setStepOrder(s.stepOrder());
        po.setDescription(s.description());
        po.setAssigneeBotId(s.assigneeBotId());
        po.setStatus(s.status());
        if (stepMapper.selectById(s.id()) == null) {
            stepMapper.insert(po);
        } else {
            stepMapper.updateById(po);
        }
        return s;
    }

    @Override
    public List<BotGroupPlanStep> listPlanSteps(String planId) {
        return stepMapper.selectList(new LambdaQueryWrapper<BotGroupPlanStepPO>()
                        .eq(BotGroupPlanStepPO::getPlanId, planId)
                        .orderByAsc(BotGroupPlanStepPO::getStepOrder))
                .stream()
                .map(BotGroupRepositoryAdapter::toStep)
                .toList();
    }

    @Override
    public Optional<BotGroupPlanStep> updatePlanStepStatus(String planId, String stepId, String status) {
        BotGroupPlanStepPO po = stepMapper.selectOne(new LambdaQueryWrapper<BotGroupPlanStepPO>()
                .eq(BotGroupPlanStepPO::getPlanId, planId)
                .eq(BotGroupPlanStepPO::getId, stepId));
        if (po == null) {
            return Optional.empty();
        }
        po.setStatus(status);
        stepMapper.updateById(po);
        return Optional.of(toStep(po));
    }

    private static BotGroup toGroup(BotGroupPO po) {
        return new BotGroup(po.getId(), po.getAccountId(), po.getName(), po.getDescription(), po.getCreatedAt(), po.getUpdatedAt());
    }

    private static BotGroupMessage toMessage(BotGroupMessagePO po) {
        return new BotGroupMessage(
                po.getId(), po.getGroupId(), po.getThreadRootId(),
                po.getSenderType(), po.getSenderId(), po.getContentText(),
                po.getMetadataJson(), po.getCreatedAt()
        );
    }

    private static BotGroupPlanStep toStep(BotGroupPlanStepPO po) {
        return new BotGroupPlanStep(
                po.getId(), po.getPlanId(), po.getStepOrder(),
                po.getDescription(), po.getAssigneeBotId(), po.getStatus()
        );
    }
}
