package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("bot_profiles")
public class BotProfilePO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String name;
    private String avatarJson;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String rolePrompt;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String systemInstructions;
    private String defaultHarness;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String defaultModel;
    private String skillsJson;
    private String toolsJson;
    private int version;
    private boolean isCloud;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getAvatarJson() { return avatarJson; }
    public void setAvatarJson(String avatarJson) { this.avatarJson = avatarJson; }
    public String getRolePrompt() { return rolePrompt; }
    public void setRolePrompt(String rolePrompt) { this.rolePrompt = rolePrompt; }
    public String getSystemInstructions() { return systemInstructions; }
    public void setSystemInstructions(String systemInstructions) { this.systemInstructions = systemInstructions; }
    public String getDefaultHarness() { return defaultHarness; }
    public void setDefaultHarness(String defaultHarness) { this.defaultHarness = defaultHarness; }
    public String getDefaultModel() { return defaultModel; }
    public void setDefaultModel(String defaultModel) { this.defaultModel = defaultModel; }
    public String getSkillsJson() { return skillsJson; }
    public void setSkillsJson(String skillsJson) { this.skillsJson = skillsJson; }
    public String getToolsJson() { return toolsJson; }
    public void setToolsJson(String toolsJson) { this.toolsJson = toolsJson; }
    public int getVersion() { return version; }
    public void setVersion(int version) { this.version = version; }
    public boolean isCloud() { return isCloud; }
    public void setCloud(boolean cloud) { isCloud = cloud; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
