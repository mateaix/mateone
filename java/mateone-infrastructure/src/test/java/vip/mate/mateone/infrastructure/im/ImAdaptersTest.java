package vip.mate.mateone.infrastructure.im;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ImAdaptersTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final FeishuAdapter feishu = new FeishuAdapter(mapper);
    private final DingTalkAdapter dingtalk = new DingTalkAdapter(mapper);

    @Test
    void feishuNormalizesEventV2AndChallengeAndBuildsCard() {
        var challenge = feishu.normalizeWebhook("{\"challenge\":\"ch_xyz_123\"}");
        assertEquals("ch_xyz_123", challenge.challengeResponse());

        String eventPayload = """
                {
                  "header": { "event_id": "evt_1" },
                  "event": {
                    "sender": { "sender_id": { "open_id": "ou_alice" } },
                    "message": { "message_id": "om_99", "content": "{\\"text\\":\\"Deploy branch main\\"}" }
                  }
                }
                """;
        ImTransportPort.InboundNormalizedMessage norm = feishu.normalizeWebhook(eventPayload);
        assertEquals("om_99", norm.externalMessageId());
        assertEquals("ou_alice", norm.senderId());
        assertEquals("Deploy branch main", norm.contentText());

        String card = feishu.buildInteractiveCardJson("PR Ready", "**All checks green**", List.of(Map.of("label", "Approve", "action", "approve_pr")));
        assertTrue(card.contains("lark_md"));
        assertTrue(card.contains("Approve"));
    }

    @Test
    void dingTalkNormalizesRobotCallbackAndBuildsMarkdown() {
        String callback = """
                {
                  "msgId": "msg_dt_1",
                  "senderStaffId": "staff_42",
                  "text": { "content": "  check status  " }
                }
                """;
        var norm = dingtalk.normalizeWebhook(callback);
        assertEquals("msg_dt_1", norm.externalMessageId());
        assertEquals("staff_42", norm.senderId());
        assertEquals("check status", norm.contentText());

        String md = dingtalk.buildMarkdownPayload("Build", "## Passed");
        assertTrue(md.contains("\"msgtype\":\"markdown\""));
    }
}
