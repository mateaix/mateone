package vip.mate.mateone.domain.bot;

import java.util.List;
import java.util.Optional;

public interface BotGroupRepository {
    BotGroup saveGroup(BotGroup group);

    List<BotGroup> findGroupsByAccountId(String accountId);

    Optional<BotGroup> findGroupByIdAndAccountId(String groupId, String accountId);

    void deleteGroup(String groupId, String accountId);

    BotGroupMember addMember(BotGroupMember member);

    List<BotGroupMember> listMembers(String groupId);

    boolean removeMember(String groupId, String botId);

    BotGroupMessage saveMessage(BotGroupMessage message);

    List<BotGroupMessage> listMessages(String groupId);

    List<BotGroupMessage> listThreadMessages(String groupId, String threadRootId);

    BotGroupPlan savePlan(BotGroupPlan plan);

    List<BotGroupPlan> listPlans(String groupId);

    BotGroupPlanStep savePlanStep(BotGroupPlanStep step);

    List<BotGroupPlanStep> listPlanSteps(String planId);

    Optional<BotGroupPlanStep> updatePlanStepStatus(String planId, String stepId, String status);
}
