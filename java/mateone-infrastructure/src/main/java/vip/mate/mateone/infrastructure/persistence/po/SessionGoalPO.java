package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("session_goals")
public class SessionGoalPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String sessionId;
    private String accountId;
    private String title;
    private String objective;
    private String acceptanceCriteria;
    private String status;
    private int progressPct;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Integer maxTurns;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long budgetTokens;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Integer noProgressLimit;
    private int turnsUsed;
    private long tokensUsed;
    private int noProgressStreak;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String lastReason;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long waitingSince;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long usageResetAt;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long networkFirstFailedAt;
    private int networkOnlineAttempts;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long checkIntervalMs;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String verdictJson;
    private String checkpointsJson;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long nextCheckAt;
    private Long startedAt;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getObjective() { return objective; }
    public void setObjective(String objective) { this.objective = objective; }
    public String getAcceptanceCriteria() { return acceptanceCriteria; }
    public void setAcceptanceCriteria(String acceptanceCriteria) { this.acceptanceCriteria = acceptanceCriteria; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public int getProgressPct() { return progressPct; }
    public void setProgressPct(int progressPct) { this.progressPct = progressPct; }
    public Integer getMaxTurns() { return maxTurns; }
    public void setMaxTurns(Integer maxTurns) { this.maxTurns = maxTurns; }
    public Long getBudgetTokens() { return budgetTokens; }
    public void setBudgetTokens(Long budgetTokens) { this.budgetTokens = budgetTokens; }
    public Integer getNoProgressLimit() { return noProgressLimit; }
    public void setNoProgressLimit(Integer noProgressLimit) { this.noProgressLimit = noProgressLimit; }
    public int getTurnsUsed() { return turnsUsed; }
    public void setTurnsUsed(int turnsUsed) { this.turnsUsed = turnsUsed; }
    public long getTokensUsed() { return tokensUsed; }
    public void setTokensUsed(long tokensUsed) { this.tokensUsed = tokensUsed; }
    public int getNoProgressStreak() { return noProgressStreak; }
    public void setNoProgressStreak(int noProgressStreak) { this.noProgressStreak = noProgressStreak; }
    public String getLastReason() { return lastReason; }
    public void setLastReason(String lastReason) { this.lastReason = lastReason; }
    public Long getWaitingSince() { return waitingSince; }
    public void setWaitingSince(Long waitingSince) { this.waitingSince = waitingSince; }
    public Long getUsageResetAt() { return usageResetAt; }
    public void setUsageResetAt(Long usageResetAt) { this.usageResetAt = usageResetAt; }
    public Long getNetworkFirstFailedAt() { return networkFirstFailedAt; }
    public void setNetworkFirstFailedAt(Long networkFirstFailedAt) { this.networkFirstFailedAt = networkFirstFailedAt; }
    public int getNetworkOnlineAttempts() { return networkOnlineAttempts; }
    public void setNetworkOnlineAttempts(int networkOnlineAttempts) { this.networkOnlineAttempts = networkOnlineAttempts; }
    public Long getCheckIntervalMs() { return checkIntervalMs; }
    public void setCheckIntervalMs(Long checkIntervalMs) { this.checkIntervalMs = checkIntervalMs; }
    public String getVerdictJson() { return verdictJson; }
    public void setVerdictJson(String verdictJson) { this.verdictJson = verdictJson; }
    public String getCheckpointsJson() { return checkpointsJson; }
    public void setCheckpointsJson(String checkpointsJson) { this.checkpointsJson = checkpointsJson; }
    public Long getNextCheckAt() { return nextCheckAt; }
    public void setNextCheckAt(Long nextCheckAt) { this.nextCheckAt = nextCheckAt; }
    public Long getStartedAt() { return startedAt; }
    public void setStartedAt(Long startedAt) { this.startedAt = startedAt; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
