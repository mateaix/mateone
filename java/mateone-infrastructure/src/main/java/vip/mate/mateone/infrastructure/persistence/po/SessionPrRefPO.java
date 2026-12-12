package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("session_pr_refs")
public class SessionPrRefPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String sessionId;
    private String provider;
    private String repoSlug;
    private long prNumber;
    private String prUrl;
    private String state;
    private String ciStatus;
    private Boolean mergeable;
    private long lastCheckedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public String getProvider() { return provider; }
    public void setProvider(String provider) { this.provider = provider; }
    public String getRepoSlug() { return repoSlug; }
    public void setRepoSlug(String repoSlug) { this.repoSlug = repoSlug; }
    public long getPrNumber() { return prNumber; }
    public void setPrNumber(long prNumber) { this.prNumber = prNumber; }
    public String getPrUrl() { return prUrl; }
    public void setPrUrl(String prUrl) { this.prUrl = prUrl; }
    public String getState() { return state; }
    public void setState(String state) { this.state = state; }
    public String getCiStatus() { return ciStatus; }
    public void setCiStatus(String ciStatus) { this.ciStatus = ciStatus; }
    public Boolean getMergeable() { return mergeable; }
    public void setMergeable(Boolean mergeable) { this.mergeable = mergeable; }
    public long getLastCheckedAt() { return lastCheckedAt; }
    public void setLastCheckedAt(long lastCheckedAt) { this.lastCheckedAt = lastCheckedAt; }
}
