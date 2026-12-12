package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("schedules")
public class SchedulePO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String name;
    private String cronExpr;
    private String agentKind;
    private String executionMode;
    private String workspaceKind;
    private String workingDir;
    private String promptOrCommand;
    private String notifyConfigJson;
    private String webhookToken;
    private String status;
    private Long nextRunAt;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getCronExpr() { return cronExpr; }
    public void setCronExpr(String cronExpr) { this.cronExpr = cronExpr; }
    public String getAgentKind() { return agentKind; }
    public void setAgentKind(String agentKind) { this.agentKind = agentKind; }
    public String getExecutionMode() { return executionMode; }
    public void setExecutionMode(String executionMode) { this.executionMode = executionMode; }
    public String getWorkspaceKind() { return workspaceKind; }
    public void setWorkspaceKind(String workspaceKind) { this.workspaceKind = workspaceKind; }
    public String getWorkingDir() { return workingDir; }
    public void setWorkingDir(String workingDir) { this.workingDir = workingDir; }
    public String getPromptOrCommand() { return promptOrCommand; }
    public void setPromptOrCommand(String promptOrCommand) { this.promptOrCommand = promptOrCommand; }
    public String getNotifyConfigJson() { return notifyConfigJson; }
    public void setNotifyConfigJson(String notifyConfigJson) { this.notifyConfigJson = notifyConfigJson; }
    public String getWebhookToken() { return webhookToken; }
    public void setWebhookToken(String webhookToken) { this.webhookToken = webhookToken; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Long getNextRunAt() { return nextRunAt; }
    public void setNextRunAt(Long nextRunAt) { this.nextRunAt = nextRunAt; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
