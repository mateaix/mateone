package vip.mate.mateone.application.bot;

import vip.mate.mateone.domain.bot.BotGroup;
import vip.mate.mateone.domain.bot.BotGroupMember;
import vip.mate.mateone.domain.bot.BotGroupMessage;
import vip.mate.mateone.domain.bot.BotGroupPlan;
import vip.mate.mateone.domain.bot.BotGroupPlanStep;
import vip.mate.mateone.domain.bot.BotGroupRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

public class BotGroupApplicationService {

    public record CreateGroupCommand(String name, String description) {
    }

    public record AddMemberCommand(String botId, String role) {
    }

    public record PostGroupMessageCommand(
            String threadRootId,
            String senderType,
            String senderId,
            String contentText,
            String metadataJson
    ) {
    }

    public record CreatePlanStepInput(String description, String assigneeBotId) {
    }

    public record CreatePlanCommand(String title, List<CreatePlanStepInput> steps) {
    }

    public record PlanWithStepsView(BotGroupPlan plan, List<BotGroupPlanStep> steps) {
    }

    private final BotGroupRepository groupRepo;

    public BotGroupApplicationService(BotGroupRepository groupRepo) {
        this.groupRepo = groupRepo;
    }

    public List<BotGroup> listGroups(String accountId) {
        return groupRepo.findGroupsByAccountId(accountId);
    }

    public BotGroup createGroup(String accountId, CreateGroupCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot_group.name_required", "Group name is required");
        }
        long now = Instant.now().toEpochMilli();
        BotGroup group = new BotGroup(
                "grp_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                accountId,
                cmd.name().trim(),
                cmd.description(),
                now,
                now
        );
        return groupRepo.saveGroup(group);
    }

    public void deleteGroup(String accountId, String groupId) {
        groupRepo.deleteGroup(groupId, accountId);
    }

    public BotGroupMember addMember(String accountId, String groupId, AddMemberCommand cmd) {
        requireOwnedGroup(accountId, groupId);
        if (cmd == null || cmd.botId() == null || cmd.botId().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot_group.bot_id_required", "botId is required");
        }
        String role = (cmd.role() == null || cmd.role().isBlank()) ? "member" : cmd.role().trim();
        return groupRepo.addMember(new BotGroupMember(
                groupId,
                cmd.botId().trim(),
                role,
                Instant.now().toEpochMilli()
        ));
    }

    public List<BotGroupMember> listMembers(String accountId, String groupId) {
        requireOwnedGroup(accountId, groupId);
        return groupRepo.listMembers(groupId);
    }

    public boolean removeMember(String accountId, String groupId, String botId) {
        requireOwnedGroup(accountId, groupId);
        return groupRepo.removeMember(groupId, botId);
    }

    public BotGroupMessage postMessage(String accountId, String groupId, PostGroupMessageCommand cmd) {
        requireOwnedGroup(accountId, groupId);
        if (cmd == null || cmd.contentText() == null || cmd.contentText().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot_group.content_required", "contentText is required");
        }
        String senderType = (cmd.senderType() == null || cmd.senderType().isBlank()) ? "user" : cmd.senderType().trim();
        String senderId = (cmd.senderId() == null || cmd.senderId().isBlank()) ? accountId : cmd.senderId().trim();
        BotGroupMessage msg = new BotGroupMessage(
                "gmsg_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                groupId,
                cmd.threadRootId(),
                senderType,
                senderId,
                cmd.contentText(),
                cmd.metadataJson() != null ? cmd.metadataJson() : "{}",
                Instant.now().toEpochMilli()
        );
        return groupRepo.saveMessage(msg);
    }

    public List<BotGroupMessage> listMessages(String accountId, String groupId, String threadRootId) {
        requireOwnedGroup(accountId, groupId);
        if (threadRootId != null && !threadRootId.isBlank()) {
            return groupRepo.listThreadMessages(groupId, threadRootId.trim());
        }
        return groupRepo.listMessages(groupId);
    }

    public PlanWithStepsView createPlan(String accountId, String groupId, CreatePlanCommand cmd) {
        requireOwnedGroup(accountId, groupId);
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot_group.plan_title_required", "Plan title is required");
        }
        String planId = "gpln_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        BotGroupPlan plan = groupRepo.savePlan(new BotGroupPlan(
                planId,
                groupId,
                cmd.title().trim(),
                "active",
                Instant.now().toEpochMilli()
        ));
        List<BotGroupPlanStep> savedSteps = new ArrayList<>();
        if (cmd.steps() != null) {
            int order = 1;
            for (CreatePlanStepInput input : cmd.steps()) {
                if (input == null || input.description() == null || input.description().isBlank()) {
                    continue;
                }
                savedSteps.add(groupRepo.savePlanStep(new BotGroupPlanStep(
                        "gstp_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                        planId,
                        order++,
                        input.description().trim(),
                        input.assigneeBotId(),
                        "pending"
                )));
            }
        }
        return new PlanWithStepsView(plan, savedSteps);
    }

    public List<PlanWithStepsView> listPlans(String accountId, String groupId) {
        requireOwnedGroup(accountId, groupId);
        return groupRepo.listPlans(groupId).stream()
                .map(p -> new PlanWithStepsView(p, groupRepo.listPlanSteps(p.id())))
                .toList();
    }

    public BotGroupPlanStep updateStepStatus(
            String accountId,
            String groupId,
            String planId,
            String stepId,
            String status
    ) {
        requireOwnedGroup(accountId, groupId);
        if (status == null || status.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot_group.status_required", "status is required");
        }
        return groupRepo.updatePlanStepStatus(planId, stepId, status.trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.bot_group.plan_step_not_found", "Plan step not found"));
    }

    private BotGroup requireOwnedGroup(String accountId, String groupId) {
        return groupRepo.findGroupByIdAndAccountId(groupId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.bot_group.not_found", "Bot group not found"));
    }
}
