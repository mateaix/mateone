package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("devices")
public class DevicePO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String deviceName;
    private String platform;
    private String appVersion;
    private String deviceInfoJson;
    private boolean remoteControlEnabled;
    private boolean remoteDesktopEnabled;
    private boolean online;
    private boolean busy;
    private long lastSeenAt;
    private String pairingToken;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getDeviceName() { return deviceName; }
    public void setDeviceName(String deviceName) { this.deviceName = deviceName; }
    public String getPlatform() { return platform; }
    public void setPlatform(String platform) { this.platform = platform; }
    public String getAppVersion() { return appVersion; }
    public void setAppVersion(String appVersion) { this.appVersion = appVersion; }
    public String getDeviceInfoJson() { return deviceInfoJson; }
    public void setDeviceInfoJson(String deviceInfoJson) { this.deviceInfoJson = deviceInfoJson; }
    public boolean isRemoteControlEnabled() { return remoteControlEnabled; }
    public void setRemoteControlEnabled(boolean remoteControlEnabled) { this.remoteControlEnabled = remoteControlEnabled; }
    public boolean isRemoteDesktopEnabled() { return remoteDesktopEnabled; }
    public void setRemoteDesktopEnabled(boolean remoteDesktopEnabled) { this.remoteDesktopEnabled = remoteDesktopEnabled; }
    public boolean isOnline() { return online; }
    public void setOnline(boolean online) { this.online = online; }
    public boolean isBusy() { return busy; }
    public void setBusy(boolean busy) { this.busy = busy; }
    public long getLastSeenAt() { return lastSeenAt; }
    public void setLastSeenAt(long lastSeenAt) { this.lastSeenAt = lastSeenAt; }
    public String getPairingToken() { return pairingToken; }
    public void setPairingToken(String pairingToken) { this.pairingToken = pairingToken; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
