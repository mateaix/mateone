package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.TableName;

@TableName("session_task_tags")
public class SessionTaskTagPO {

    private String sessionId;
    private String tagId;

    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public String getTagId() { return tagId; }
    public void setTagId(String tagId) { this.tagId = tagId; }
}
