package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("cloud_share_grants")
public class CloudShareGrantPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String grantType;
    private String ownerAccountId;
    private String tenantId;
    private String resourceId;
    private String resourceName;
    private String inviteTokenHash;
    private String invitePreview;
    private String granteeAccountId;
    private boolean guestAllowed;
    private String permissionsJson;
    private long quotaLimitUsdMicros;
    private long quotaUsedUsdMicros;
    private int maxUses;
    private int usedCount;
    private String status;
    private Long expiresAt;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getGrantType() { return grantType; }
    public void setGrantType(String grantType) { this.grantType = grantType; }
    public String getOwnerAccountId() { return ownerAccountId; }
    public void setOwnerAccountId(String ownerAccountId) { this.ownerAccountId = ownerAccountId; }
    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getResourceId() { return resourceId; }
    public void setResourceId(String resourceId) { this.resourceId = resourceId; }
    public String getResourceName() { return resourceName; }
    public void setResourceName(String resourceName) { this.resourceName = resourceName; }
    public String getInviteTokenHash() { return inviteTokenHash; }
    public void setInviteTokenHash(String inviteTokenHash) { this.inviteTokenHash = inviteTokenHash; }
    public String getInvitePreview() { return invitePreview; }
    public void setInvitePreview(String invitePreview) { this.invitePreview = invitePreview; }
    public String getGranteeAccountId() { return granteeAccountId; }
    public void setGranteeAccountId(String granteeAccountId) { this.granteeAccountId = granteeAccountId; }
    public boolean isGuestAllowed() { return guestAllowed; }
    public void setGuestAllowed(boolean guestAllowed) { this.guestAllowed = guestAllowed; }
    public String getPermissionsJson() { return permissionsJson; }
    public void setPermissionsJson(String permissionsJson) { this.permissionsJson = permissionsJson; }
    public long getQuotaLimitUsdMicros() { return quotaLimitUsdMicros; }
    public void setQuotaLimitUsdMicros(long quotaLimitUsdMicros) { this.quotaLimitUsdMicros = quotaLimitUsdMicros; }
    public long getQuotaUsedUsdMicros() { return quotaUsedUsdMicros; }
    public void setQuotaUsedUsdMicros(long quotaUsedUsdMicros) { this.quotaUsedUsdMicros = quotaUsedUsdMicros; }
    public int getMaxUses() { return maxUses; }
    public void setMaxUses(int maxUses) { this.maxUses = maxUses; }
    public int getUsedCount() { return usedCount; }
    public void setUsedCount(int usedCount) { this.usedCount = usedCount; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Long getExpiresAt() { return expiresAt; }
    public void setExpiresAt(Long expiresAt) { this.expiresAt = expiresAt; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
