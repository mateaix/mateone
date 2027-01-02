package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("im_account_defaults")
public class ImAccountDefaultsPO {

    @TableId(type = IdType.INPUT)
    private String accountId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String defaultBotId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String defaultWorkingDir;
    private String groupPolicy;
    private boolean autoChunk;
    private long updatedAt;

    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getDefaultBotId() { return defaultBotId; }
    public void setDefaultBotId(String defaultBotId) { this.defaultBotId = defaultBotId; }
    public String getDefaultWorkingDir() { return defaultWorkingDir; }
    public void setDefaultWorkingDir(String defaultWorkingDir) { this.defaultWorkingDir = defaultWorkingDir; }
    public String getGroupPolicy() { return groupPolicy; }
    public void setGroupPolicy(String groupPolicy) { this.groupPolicy = groupPolicy; }
    public boolean isAutoChunk() { return autoChunk; }
    public void setAutoChunk(boolean autoChunk) { this.autoChunk = autoChunk; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
