package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("orca_workers")
public class OrcaWorkerPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String teamId;
    private String name;
    private String role;
    private String harnessKind;
    private String modelId;
    private String worktreePath;
    private String hostDeviceId;
    private String status;
    private Long attentionAckAt;
    private String lastReportText;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getTeamId() { return teamId; }
    public void setTeamId(String teamId) { this.teamId = teamId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }
    public String getHarnessKind() { return harnessKind; }
    public void setHarnessKind(String harnessKind) { this.harnessKind = harnessKind; }
    public String getModelId() { return modelId; }
    public void setModelId(String modelId) { this.modelId = modelId; }
    public String getWorktreePath() { return worktreePath; }
    public void setWorktreePath(String worktreePath) { this.worktreePath = worktreePath; }
    public String getHostDeviceId() { return hostDeviceId; }
    public void setHostDeviceId(String hostDeviceId) { this.hostDeviceId = hostDeviceId; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Long getAttentionAckAt() { return attentionAckAt; }
    public void setAttentionAckAt(Long attentionAckAt) { this.attentionAckAt = attentionAckAt; }
    public String getLastReportText() { return lastReportText; }
    public void setLastReportText(String lastReportText) { this.lastReportText = lastReportText; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
