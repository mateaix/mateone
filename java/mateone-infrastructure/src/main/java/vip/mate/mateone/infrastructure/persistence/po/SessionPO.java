package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("sessions")
public class SessionPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String deviceId;
    private String title;
    private String harnessKind;
    private String modelId;
    private String providerId;
    private String workingDir;
    private String projectDir;
    private String worktreePath;
    private String status;
    private String source;
    private String companionBotId;
    private String pinnedAt;
    private String snoozedUntil;
    private String snoozedAt;
    private String userSendAt;
    private String lastActivityAt;
    private String inboxHandledAt;
    private boolean imInboxBound;
    private boolean waitingForInput;
    private boolean unread;
    private boolean running;
    private boolean quietRun;
    private boolean following;
    private boolean projectMuted;
    private String turnInboxPolicy;
    private long contextWindowUsed;
    private long contextWindowLimit;
    private String metadataJson;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getDeviceId() { return deviceId; }
    public void setDeviceId(String deviceId) { this.deviceId = deviceId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getHarnessKind() { return harnessKind; }
    public void setHarnessKind(String harnessKind) { this.harnessKind = harnessKind; }
    public String getModelId() { return modelId; }
    public void setModelId(String modelId) { this.modelId = modelId; }
    public String getProviderId() { return providerId; }
    public void setProviderId(String providerId) { this.providerId = providerId; }
    public String getWorkingDir() { return workingDir; }
    public void setWorkingDir(String workingDir) { this.workingDir = workingDir; }
    public String getProjectDir() { return projectDir; }
    public void setProjectDir(String projectDir) { this.projectDir = projectDir; }
    public String getWorktreePath() { return worktreePath; }
    public void setWorktreePath(String worktreePath) { this.worktreePath = worktreePath; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }
    public String getCompanionBotId() { return companionBotId; }
    public void setCompanionBotId(String companionBotId) { this.companionBotId = companionBotId; }
    public String getPinnedAt() { return pinnedAt; }
    public void setPinnedAt(String pinnedAt) { this.pinnedAt = pinnedAt; }
    public String getSnoozedUntil() { return snoozedUntil; }
    public void setSnoozedUntil(String snoozedUntil) { this.snoozedUntil = snoozedUntil; }
    public String getSnoozedAt() { return snoozedAt; }
    public void setSnoozedAt(String snoozedAt) { this.snoozedAt = snoozedAt; }
    public String getUserSendAt() { return userSendAt; }
    public void setUserSendAt(String userSendAt) { this.userSendAt = userSendAt; }
    public String getLastActivityAt() { return lastActivityAt; }
    public void setLastActivityAt(String lastActivityAt) { this.lastActivityAt = lastActivityAt; }
    public String getInboxHandledAt() { return inboxHandledAt; }
    public void setInboxHandledAt(String inboxHandledAt) { this.inboxHandledAt = inboxHandledAt; }
    public boolean isImInboxBound() { return imInboxBound; }
    public void setImInboxBound(boolean imInboxBound) { this.imInboxBound = imInboxBound; }
    public boolean isWaitingForInput() { return waitingForInput; }
    public void setWaitingForInput(boolean waitingForInput) { this.waitingForInput = waitingForInput; }
    public boolean isUnread() { return unread; }
    public void setUnread(boolean unread) { this.unread = unread; }
    public boolean isRunning() { return running; }
    public void setRunning(boolean running) { this.running = running; }
    public boolean isQuietRun() { return quietRun; }
    public void setQuietRun(boolean quietRun) { this.quietRun = quietRun; }
    public boolean isFollowing() { return following; }
    public void setFollowing(boolean following) { this.following = following; }
    public boolean isProjectMuted() { return projectMuted; }
    public void setProjectMuted(boolean projectMuted) { this.projectMuted = projectMuted; }
    public String getTurnInboxPolicy() { return turnInboxPolicy; }
    public void setTurnInboxPolicy(String turnInboxPolicy) { this.turnInboxPolicy = turnInboxPolicy; }
    public long getContextWindowUsed() { return contextWindowUsed; }
    public void setContextWindowUsed(long contextWindowUsed) { this.contextWindowUsed = contextWindowUsed; }
    public long getContextWindowLimit() { return contextWindowLimit; }
    public void setContextWindowLimit(long contextWindowLimit) { this.contextWindowLimit = contextWindowLimit; }
    public String getMetadataJson() { return metadataJson; }
    public void setMetadataJson(String metadataJson) { this.metadataJson = metadataJson; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
