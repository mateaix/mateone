package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("managed_cloud_models")
public class ManagedCloudModelPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String modelId;
    private String displayName;
    private String vendor;
    private String protocolType;
    private String upstreamBaseUrl;
    private String apiKeyEncrypted;
    private long inputCostPerMtokMicros;
    private long outputCostPerMtokMicros;
    private int contextWindow;
    private boolean supportsThinking;
    private boolean supportsVision;
    private boolean enabled;
    private int sortOrder;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getModelId() { return modelId; }
    public void setModelId(String modelId) { this.modelId = modelId; }
    public String getDisplayName() { return displayName; }
    public void setDisplayName(String displayName) { this.displayName = displayName; }
    public String getVendor() { return vendor; }
    public void setVendor(String vendor) { this.vendor = vendor; }
    public String getProtocolType() { return protocolType; }
    public void setProtocolType(String protocolType) { this.protocolType = protocolType; }
    public String getUpstreamBaseUrl() { return upstreamBaseUrl; }
    public void setUpstreamBaseUrl(String upstreamBaseUrl) { this.upstreamBaseUrl = upstreamBaseUrl; }
    public String getApiKeyEncrypted() { return apiKeyEncrypted; }
    public void setApiKeyEncrypted(String apiKeyEncrypted) { this.apiKeyEncrypted = apiKeyEncrypted; }
    public long getInputCostPerMtokMicros() { return inputCostPerMtokMicros; }
    public void setInputCostPerMtokMicros(long inputCostPerMtokMicros) { this.inputCostPerMtokMicros = inputCostPerMtokMicros; }
    public long getOutputCostPerMtokMicros() { return outputCostPerMtokMicros; }
    public void setOutputCostPerMtokMicros(long outputCostPerMtokMicros) { this.outputCostPerMtokMicros = outputCostPerMtokMicros; }
    public int getContextWindow() { return contextWindow; }
    public void setContextWindow(int contextWindow) { this.contextWindow = contextWindow; }
    public boolean isSupportsThinking() { return supportsThinking; }
    public void setSupportsThinking(boolean supportsThinking) { this.supportsThinking = supportsThinking; }
    public boolean isSupportsVision() { return supportsVision; }
    public void setSupportsVision(boolean supportsVision) { this.supportsVision = supportsVision; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public int getSortOrder() { return sortOrder; }
    public void setSortOrder(int sortOrder) { this.sortOrder = sortOrder; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
