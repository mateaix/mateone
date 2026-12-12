package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("workflow_runs")
public class WorkflowRunPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String dagId;
    private String tenantId;
    private String accountId;
    private String status;
    private String nodeStatesJson;
    private long createdAt;
    private Long finishedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getDagId() { return dagId; }
    public void setDagId(String dagId) { this.dagId = dagId; }
    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getNodeStatesJson() { return nodeStatesJson; }
    public void setNodeStatesJson(String nodeStatesJson) { this.nodeStatesJson = nodeStatesJson; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public Long getFinishedAt() { return finishedAt; }
    public void setFinishedAt(Long finishedAt) { this.finishedAt = finishedAt; }
}
