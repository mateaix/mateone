package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("enterprise_governance_policies")
public class EnterpriseGovernancePolicyPO {
    @TableId(type = IdType.INPUT)
    private String tenantId;
    private String organizationName;
    private int policyVersion;
    private String autopilotJson;
    private String dlpJson;
    private long updatedAt;

    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getOrganizationName() { return organizationName; }
    public void setOrganizationName(String organizationName) { this.organizationName = organizationName; }
    public int getPolicyVersion() { return policyVersion; }
    public void setPolicyVersion(int policyVersion) { this.policyVersion = policyVersion; }
    public String getAutopilotJson() { return autopilotJson; }
    public void setAutopilotJson(String autopilotJson) { this.autopilotJson = autopilotJson; }
    public String getDlpJson() { return dlpJson; }
    public void setDlpJson(String dlpJson) { this.dlpJson = dlpJson; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
