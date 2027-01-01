package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("auth_qr_handoffs")
public class QrLoginHandoffPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String creatorAccountId;
    private String approvedAccountId;
    private String scanTokenHash;
    private String pollSecretHash;
    private String status;
    private String claimerDeviceId;
    private String claimerDeviceName;
    private String claimerPlatform;
    private long expiresAt;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getCreatorAccountId() { return creatorAccountId; }
    public void setCreatorAccountId(String creatorAccountId) { this.creatorAccountId = creatorAccountId; }
    public String getApprovedAccountId() { return approvedAccountId; }
    public void setApprovedAccountId(String approvedAccountId) { this.approvedAccountId = approvedAccountId; }
    public String getScanTokenHash() { return scanTokenHash; }
    public void setScanTokenHash(String scanTokenHash) { this.scanTokenHash = scanTokenHash; }
    public String getPollSecretHash() { return pollSecretHash; }
    public void setPollSecretHash(String pollSecretHash) { this.pollSecretHash = pollSecretHash; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getClaimerDeviceId() { return claimerDeviceId; }
    public void setClaimerDeviceId(String claimerDeviceId) { this.claimerDeviceId = claimerDeviceId; }
    public String getClaimerDeviceName() { return claimerDeviceName; }
    public void setClaimerDeviceName(String claimerDeviceName) { this.claimerDeviceName = claimerDeviceName; }
    public String getClaimerPlatform() { return claimerPlatform; }
    public void setClaimerPlatform(String claimerPlatform) { this.claimerPlatform = claimerPlatform; }
    public long getExpiresAt() { return expiresAt; }
    public void setExpiresAt(long expiresAt) { this.expiresAt = expiresAt; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
