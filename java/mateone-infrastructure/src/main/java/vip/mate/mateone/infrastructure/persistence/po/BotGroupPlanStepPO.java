package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("bot_group_plan_steps")
public class BotGroupPlanStepPO {
    @TableId(type = IdType.INPUT)
    private String id;
    private String planId;
    private int stepOrder;
    private String description;
    private String assigneeBotId;
    private String status;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getPlanId() { return planId; }
    public void setPlanId(String planId) { this.planId = planId; }
    public int getStepOrder() { return stepOrder; }
    public void setStepOrder(int stepOrder) { this.stepOrder = stepOrder; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getAssigneeBotId() { return assigneeBotId; }
    public void setAssigneeBotId(String assigneeBotId) { this.assigneeBotId = assigneeBotId; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
}
