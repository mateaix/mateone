package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("enterprise_offload_jobs")
public class EnterpriseOffloadJobPO {
    @TableId(type = IdType.INPUT)
    private String id;
    private String tenantId;
    private String title;
    private String targetType;
    private String targetId;
    private String targetLabel;
    private String commandOrPrompt;
    private String status;
    private int progressPct;
    private String stdoutPreview;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getTargetType() { return targetType; }
    public void setTargetType(String targetType) { this.targetType = targetType; }
    public String getTargetId() { return targetId; }
    public void setTargetId(String targetId) { this.targetId = targetId; }
    public String getTargetLabel() { return targetLabel; }
    public void setTargetLabel(String targetLabel) { this.targetLabel = targetLabel; }
    public String getCommandOrPrompt() { return commandOrPrompt; }
    public void setCommandOrPrompt(String commandOrPrompt) { this.commandOrPrompt = commandOrPrompt; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public int getProgressPct() { return progressPct; }
    public void setProgressPct(int progressPct) { this.progressPct = progressPct; }
    public String getStdoutPreview() { return stdoutPreview; }
    public void setStdoutPreview(String stdoutPreview) { this.stdoutPreview = stdoutPreview; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
