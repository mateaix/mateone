package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.bot.BotGroupApplicationService;
import vip.mate.mateone.domain.bot.BotGroup;
import vip.mate.mateone.domain.bot.BotGroupMember;
import vip.mate.mateone.domain.bot.BotGroupMessage;
import vip.mate.mateone.domain.bot.BotGroupPlanStep;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/bot-groups")
public class BotGroupController {

    public record UpdateStepStatusRequest(String status) {
    }

    private final BotGroupApplicationService groupService;

    public BotGroupController(BotGroupApplicationService groupService) {
        this.groupService = groupService;
    }

    @GetMapping
    public ApiResponse<List<BotGroup>> listGroups() {
        return ApiResponse.ok(groupService.listGroups(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<BotGroup> createGroup(@RequestBody BotGroupApplicationService.CreateGroupCommand cmd) {
        return ApiResponse.ok(groupService.createGroup(AuthContext.requireAccountId(), cmd));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteGroup(@PathVariable("id") String id) {
        groupService.deleteGroup(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/{id}/members")
    public ApiResponse<BotGroupMember> addMember(
            @PathVariable("id") String id,
            @RequestBody BotGroupApplicationService.AddMemberCommand cmd
    ) {
        return ApiResponse.ok(groupService.addMember(AuthContext.requireAccountId(), id, cmd));
    }

    @GetMapping("/{id}/members")
    public ApiResponse<List<BotGroupMember>> listMembers(@PathVariable("id") String id) {
        return ApiResponse.ok(groupService.listMembers(AuthContext.requireAccountId(), id));
    }

    @DeleteMapping("/{id}/members/{memberId}")
    public ApiResponse<Map<String, Object>> removeMember(
            @PathVariable("id") String id,
            @PathVariable("memberId") String memberId
    ) {
        boolean removed = groupService.removeMember(AuthContext.requireAccountId(), id, memberId);
        return ApiResponse.ok(Map.of("deleted", removed));
    }

    @PostMapping("/{id}/messages")
    public ApiResponse<BotGroupMessage> postMessage(
            @PathVariable("id") String id,
            @RequestBody BotGroupApplicationService.PostGroupMessageCommand cmd
    ) {
        return ApiResponse.ok(groupService.postMessage(AuthContext.requireAccountId(), id, cmd));
    }

    @GetMapping("/{id}/messages")
    public ApiResponse<List<BotGroupMessage>> listMessages(
            @PathVariable("id") String id,
            @RequestParam(value = "threadRootId", required = false) String threadRootId
    ) {
        return ApiResponse.ok(groupService.listMessages(AuthContext.requireAccountId(), id, threadRootId));
    }

    @PostMapping("/{id}/plans")
    public ApiResponse<BotGroupApplicationService.PlanWithStepsView> createPlan(
            @PathVariable("id") String id,
            @RequestBody BotGroupApplicationService.CreatePlanCommand cmd
    ) {
        return ApiResponse.ok(groupService.createPlan(AuthContext.requireAccountId(), id, cmd));
    }

    @GetMapping("/{id}/plans")
    public ApiResponse<List<BotGroupApplicationService.PlanWithStepsView>> listPlans(@PathVariable("id") String id) {
        return ApiResponse.ok(groupService.listPlans(AuthContext.requireAccountId(), id));
    }

    @PutMapping("/{id}/plans/{planId}/steps/{stepId}")
    public ApiResponse<BotGroupPlanStep> updateStepStatus(
            @PathVariable("id") String id,
            @PathVariable("planId") String planId,
            @PathVariable("stepId") String stepId,
            @RequestBody UpdateStepStatusRequest req
    ) {
        return ApiResponse.ok(groupService.updateStepStatus(
                AuthContext.requireAccountId(), id, planId, stepId, req != null ? req.status() : null
        ));
    }
}
