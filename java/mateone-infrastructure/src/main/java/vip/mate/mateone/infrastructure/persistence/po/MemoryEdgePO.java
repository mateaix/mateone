package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("memory_edges")
public class MemoryEdgePO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String sourceMemoryId;
    private String targetMemoryId;
    private String relation;
    private double weight;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getSourceMemoryId() { return sourceMemoryId; }
    public void setSourceMemoryId(String sourceMemoryId) { this.sourceMemoryId = sourceMemoryId; }
    public String getTargetMemoryId() { return targetMemoryId; }
    public void setTargetMemoryId(String targetMemoryId) { this.targetMemoryId = targetMemoryId; }
    public String getRelation() { return relation; }
    public void setRelation(String relation) { this.relation = relation; }
    public double getWeight() { return weight; }
    public void setWeight(double weight) { this.weight = weight; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
