package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("github_observations")
public class GithubObservationPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String prRefId;
    private String observationType;
    private String payloadJson;
    private boolean resolved;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getPrRefId() { return prRefId; }
    public void setPrRefId(String prRefId) { this.prRefId = prRefId; }
    public String getObservationType() { return observationType; }
    public void setObservationType(String observationType) { this.observationType = observationType; }
    public String getPayloadJson() { return payloadJson; }
    public void setPayloadJson(String payloadJson) { this.payloadJson = payloadJson; }
    public boolean isResolved() { return resolved; }
    public void setResolved(boolean resolved) { this.resolved = resolved; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
