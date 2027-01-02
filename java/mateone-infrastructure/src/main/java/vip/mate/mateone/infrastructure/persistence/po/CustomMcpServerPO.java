package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("custom_mcp_servers")
public class CustomMcpServerPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String name;
    private String transport;
    private String endpointOrCommand;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String envEncrypted;
    private boolean enabled;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getTransport() { return transport; }
    public void setTransport(String transport) { this.transport = transport; }
    public String getEndpointOrCommand() { return endpointOrCommand; }
    public void setEndpointOrCommand(String endpointOrCommand) { this.endpointOrCommand = endpointOrCommand; }
    public String getEnvEncrypted() { return envEncrypted; }
    public void setEnvEncrypted(String envEncrypted) { this.envEncrypted = envEncrypted; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
