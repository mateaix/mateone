package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("im_cloud_dispatches")
public class ImCloudDispatchPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String platform;
    private String externalChatId;
    private String externalMessageId;
    private String externalSenderId;
    private String resolvedAccountId;
    private String targetDeviceId;
    private String deviceCommandId;
    private String dispatchType;
    private String status;
    private String promptPreview;
    private String detail;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getPlatform() { return platform; }
    public void setPlatform(String platform) { this.platform = platform; }
    public String getExternalChatId() { return externalChatId; }
    public void setExternalChatId(String externalChatId) { this.externalChatId = externalChatId; }
    public String getExternalMessageId() { return externalMessageId; }
    public void setExternalMessageId(String externalMessageId) { this.externalMessageId = externalMessageId; }
    public String getExternalSenderId() { return externalSenderId; }
    public void setExternalSenderId(String externalSenderId) { this.externalSenderId = externalSenderId; }
    public String getResolvedAccountId() { return resolvedAccountId; }
    public void setResolvedAccountId(String resolvedAccountId) { this.resolvedAccountId = resolvedAccountId; }
    public String getTargetDeviceId() { return targetDeviceId; }
    public void setTargetDeviceId(String targetDeviceId) { this.targetDeviceId = targetDeviceId; }
    public String getDeviceCommandId() { return deviceCommandId; }
    public void setDeviceCommandId(String deviceCommandId) { this.deviceCommandId = deviceCommandId; }
    public String getDispatchType() { return dispatchType; }
    public void setDispatchType(String dispatchType) { this.dispatchType = dispatchType; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getPromptPreview() { return promptPreview; }
    public void setPromptPreview(String promptPreview) { this.promptPreview = promptPreview; }
    public String getDetail() { return detail; }
    public void setDetail(String detail) { this.detail = detail; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
