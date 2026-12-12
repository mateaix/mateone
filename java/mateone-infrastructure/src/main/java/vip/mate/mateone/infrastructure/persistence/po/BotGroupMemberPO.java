package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.TableName;

@TableName("bot_group_members")
public class BotGroupMemberPO {
    private String groupId;
    private String botId;
    private String role;
    private long joinedAt;

    public String getGroupId() { return groupId; }
    public void setGroupId(String groupId) { this.groupId = groupId; }
    public String getBotId() { return botId; }
    public void setBotId(String botId) { this.botId = botId; }
    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }
    public long getJoinedAt() { return joinedAt; }
    public void setJoinedAt(long joinedAt) { this.joinedAt = joinedAt; }
}
