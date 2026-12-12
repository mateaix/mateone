package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("review_start_receipts")
public class ReviewStartReceiptPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String sessionId;
    private String reviewerWorkerId;
    private String status;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public String getReviewerWorkerId() { return reviewerWorkerId; }
    public void setReviewerWorkerId(String reviewerWorkerId) { this.reviewerWorkerId = reviewerWorkerId; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
