package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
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
    private String verdictJson;
    private String checkpointsJson;
    private Long nextCheckAt;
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
    public String getVerdictJson() { return verdictJson; }
    public void setVerdictJson(String verdictJson) { this.verdictJson = verdictJson; }
    public String getCheckpointsJson() { return checkpointsJson; }
    public void setCheckpointsJson(String checkpointsJson) { this.checkpointsJson = checkpointsJson; }
    public Long getNextCheckAt() { return nextCheckAt; }
    public void setNextCheckAt(Long nextCheckAt) { this.nextCheckAt = nextCheckAt; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
