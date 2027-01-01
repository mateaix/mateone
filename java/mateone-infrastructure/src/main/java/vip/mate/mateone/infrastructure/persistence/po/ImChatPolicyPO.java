package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("im_chat_policies")
public class ImChatPolicyPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String tenantId;
    private String platform;
    private String externalChatId;
    private String chatType;
    private String triggerMode;
    private String allowedSenderIds;
    private boolean allowLegacyMembers;
    private boolean topicModeEnabled;
    private String botId;
    private boolean enabled;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getPlatform() { return platform; }
    public void setPlatform(String platform) { this.platform = platform; }
    public String getExternalChatId() { return externalChatId; }
    public void setExternalChatId(String externalChatId) { this.externalChatId = externalChatId; }
    public String getChatType() { return chatType; }
    public void setChatType(String chatType) { this.chatType = chatType; }
    public String getTriggerMode() { return triggerMode; }
    public void setTriggerMode(String triggerMode) { this.triggerMode = triggerMode; }
    public String getAllowedSenderIds() { return allowedSenderIds; }
    public void setAllowedSenderIds(String allowedSenderIds) { this.allowedSenderIds = allowedSenderIds; }
    public boolean isAllowLegacyMembers() { return allowLegacyMembers; }
    public void setAllowLegacyMembers(boolean allowLegacyMembers) { this.allowLegacyMembers = allowLegacyMembers; }
    public boolean isTopicModeEnabled() { return topicModeEnabled; }
    public void setTopicModeEnabled(boolean topicModeEnabled) { this.topicModeEnabled = topicModeEnabled; }
    public String getBotId() { return botId; }
    public void setBotId(String botId) { this.botId = botId; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
