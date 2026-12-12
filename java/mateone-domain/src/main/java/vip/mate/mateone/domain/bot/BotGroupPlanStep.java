package vip.mate.mateone.domain.bot;

public record BotGroupPlanStep(
        String id,
        String planId,
        int stepOrder,
        String description,
        String assigneeBotId,
        String status
) {
}
