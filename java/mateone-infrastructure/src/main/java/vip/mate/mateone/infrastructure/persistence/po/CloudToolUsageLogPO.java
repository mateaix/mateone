package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("cloud_tool_usage_logs")
public class CloudToolUsageLogPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String tenantId;
    private String toolName;
    private String idempotencyKey;
    private int units;
    private long billableCostUsdMicros;
    private boolean freeTierUsed;
    private String status;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getToolName() { return toolName; }
    public void setToolName(String toolName) { this.toolName = toolName; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public void setIdempotencyKey(String idempotencyKey) { this.idempotencyKey = idempotencyKey; }
    public int getUnits() { return units; }
    public void setUnits(int units) { this.units = units; }
    public long getBillableCostUsdMicros() { return billableCostUsdMicros; }
    public void setBillableCostUsdMicros(long billableCostUsdMicros) { this.billableCostUsdMicros = billableCostUsdMicros; }
    public boolean isFreeTierUsed() { return freeTierUsed; }
    public void setFreeTierUsed(boolean freeTierUsed) { this.freeTierUsed = freeTierUsed; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
