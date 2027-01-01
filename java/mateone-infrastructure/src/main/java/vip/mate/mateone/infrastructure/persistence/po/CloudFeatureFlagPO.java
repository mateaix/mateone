package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("cloud_feature_flags")
public class CloudFeatureFlagPO {

    @TableId(type = IdType.INPUT)
    private String flagKey;
    private boolean enabled;
    private int rolloutPercent;
    private String targetRegion;
    private String targetTenantIds;
    private String minClientVersion;
    private String payloadJson;
    private String description;
    private String updatedBy;
    private long updatedAt;

    public String getFlagKey() { return flagKey; }
    public void setFlagKey(String flagKey) { this.flagKey = flagKey; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public int getRolloutPercent() { return rolloutPercent; }
    public void setRolloutPercent(int rolloutPercent) { this.rolloutPercent = rolloutPercent; }
    public String getTargetRegion() { return targetRegion; }
    public void setTargetRegion(String targetRegion) { this.targetRegion = targetRegion; }
    public String getTargetTenantIds() { return targetTenantIds; }
    public void setTargetTenantIds(String targetTenantIds) { this.targetTenantIds = targetTenantIds; }
    public String getMinClientVersion() { return minClientVersion; }
    public void setMinClientVersion(String minClientVersion) { this.minClientVersion = minClientVersion; }
    public String getPayloadJson() { return payloadJson; }
    public void setPayloadJson(String payloadJson) { this.payloadJson = payloadJson; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(String updatedBy) { this.updatedBy = updatedBy; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
