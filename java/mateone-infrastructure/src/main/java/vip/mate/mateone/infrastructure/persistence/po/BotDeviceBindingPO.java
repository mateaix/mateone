package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("bot_device_bindings")
public class BotDeviceBindingPO {

    @TableId(value = "bot_id", type = IdType.INPUT)
    private String botId;
    private String ownerAccountId;
    private String deviceId;
    private long migrationEpoch;
    private String previousDeviceId;
    private String status;
    private long createdAt;
    private long updatedAt;

    public String getBotId() { return botId; }
    public void setBotId(String botId) { this.botId = botId; }
    public String getOwnerAccountId() { return ownerAccountId; }
    public void setOwnerAccountId(String ownerAccountId) { this.ownerAccountId = ownerAccountId; }
    public String getDeviceId() { return deviceId; }
    public void setDeviceId(String deviceId) { this.deviceId = deviceId; }
    public long getMigrationEpoch() { return migrationEpoch; }
    public void setMigrationEpoch(long migrationEpoch) { this.migrationEpoch = migrationEpoch; }
    public String getPreviousDeviceId() { return previousDeviceId; }
    public void setPreviousDeviceId(String previousDeviceId) { this.previousDeviceId = previousDeviceId; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
