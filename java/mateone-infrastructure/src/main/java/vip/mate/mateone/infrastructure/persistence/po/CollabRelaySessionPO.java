package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("collab_relay_sessions")
public class CollabRelaySessionPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String ownerAccountId;
    private String tenantId;
    private String deviceId;
    private String roomId;
    private String relayEndpoint;
    private String e2eeKeyFingerprint;
    private boolean allowGuests;
    private int maxPeers;
    private int activePeers;
    private String status;
    private long expiresAt;
    private long lastHeartbeatAt;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getOwnerAccountId() { return ownerAccountId; }
    public void setOwnerAccountId(String ownerAccountId) { this.ownerAccountId = ownerAccountId; }
    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getDeviceId() { return deviceId; }
    public void setDeviceId(String deviceId) { this.deviceId = deviceId; }
    public String getRoomId() { return roomId; }
    public void setRoomId(String roomId) { this.roomId = roomId; }
    public String getRelayEndpoint() { return relayEndpoint; }
    public void setRelayEndpoint(String relayEndpoint) { this.relayEndpoint = relayEndpoint; }
    public String getE2eeKeyFingerprint() { return e2eeKeyFingerprint; }
    public void setE2eeKeyFingerprint(String e2eeKeyFingerprint) { this.e2eeKeyFingerprint = e2eeKeyFingerprint; }
    public boolean isAllowGuests() { return allowGuests; }
    public void setAllowGuests(boolean allowGuests) { this.allowGuests = allowGuests; }
    public int getMaxPeers() { return maxPeers; }
    public void setMaxPeers(int maxPeers) { this.maxPeers = maxPeers; }
    public int getActivePeers() { return activePeers; }
    public void setActivePeers(int activePeers) { this.activePeers = activePeers; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public long getExpiresAt() { return expiresAt; }
    public void setExpiresAt(long expiresAt) { this.expiresAt = expiresAt; }
    public long getLastHeartbeatAt() { return lastHeartbeatAt; }
    public void setLastHeartbeatAt(long lastHeartbeatAt) { this.lastHeartbeatAt = lastHeartbeatAt; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
