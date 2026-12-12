package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("agent_handoffs")
public class AgentHandoffPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String sessionId;
    private String fromHarness;
    private String toHarness;
    private String summaryText;
    private String contextSnapshotJson;
    private String status;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public String getFromHarness() { return fromHarness; }
    public void setFromHarness(String fromHarness) { this.fromHarness = fromHarness; }
    public String getToHarness() { return toHarness; }
    public void setToHarness(String toHarness) { this.toHarness = toHarness; }
    public String getSummaryText() { return summaryText; }
    public void setSummaryText(String summaryText) { this.summaryText = summaryText; }
    public String getContextSnapshotJson() { return contextSnapshotJson; }
    public void setContextSnapshotJson(String contextSnapshotJson) { this.contextSnapshotJson = contextSnapshotJson; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
