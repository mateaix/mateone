package vip.mate.mateone.infrastructure.im;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.domain.im.ImBinding;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ImAdaptersTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final FeishuAdapter feishu = new FeishuAdapter(mapper);
    private final DingTalkAdapter dingtalk = new DingTalkAdapter(mapper);
    private final WeComAdapter wecom = new WeComAdapter(mapper);
    private final WeChatILinkAdapter wechat = new WeChatILinkAdapter(mapper);
    private final SlackAdapter slack = new SlackAdapter(mapper);
    private final TelegramAdapter telegram = new TelegramAdapter(mapper);
    private final DiscordAdapter discord = new DiscordAdapter(mapper);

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

    @Test
    void weComAndWeChatILinkNormalizePayloadsAndAdvanceSyncCursor() {
        String wecomPayload = """
                {
                  "MsgId": "wc_901",
                  "FromUserName": "wx_emp_1",
                  "Content": "Trigger nightly review"
                }
                """;
        var wcNorm = wecom.normalizeWebhook(wecomPayload);
        assertEquals("wc_901", wcNorm.externalMessageId());
        assertEquals("wx_emp_1", wcNorm.senderId());
        assertEquals("Trigger nightly review", wcNorm.contentText());

        String ilinkPayload = """
                {
                  "msgSeq": "seq_777",
                  "syncCursor": "cur_888",
                  "fromUser": "wxid_mate",
                  "content": "Summarize PR diff",
                  "attachments": [{"type":"image","url":"blob://1"}]
                }
                """;
        var ilinkNorm = wechat.normalizeWebhook(ilinkPayload);
        assertEquals("seq_777", ilinkNorm.externalMessageId());
        assertEquals("cur_888", ilinkNorm.nextSyncCursor());
        assertTrue(ilinkNorm.attachmentsJson().contains("blob://1"));

        var binding = new ImBinding("b1", "a1", "wechat", "ch1", "s1", null, null, "cur_888", true, 1L, 1L);
        var sent = wechat.sendMessage(binding, "Done", null);
        assertTrue(sent.delivered());
        assertTrue(sent.detailJson().contains("wechat-ilink-v1"));
    }

    @Test
    void slackTelegramAndDiscordNormalizeInboundAndRespectLimits() {
        var slackChallenge = slack.normalizeWebhook("{\"type\":\"url_verification\",\"challenge\":\"sl_chal\"}");
        assertEquals("sl_chal", slackChallenge.challengeResponse());

        var slackEvt = slack.normalizeWebhook("""
                {"event":{"ts":"1700.123","user":"U99","text":"Hello Slack"}}
                """);
        assertEquals("1700.123", slackEvt.externalMessageId());
        assertEquals("U99", slackEvt.senderId());
        assertEquals("Hello Slack", slackEvt.contentText());

        var tgEvt = telegram.normalizeWebhook("""
                {"update_id":10,"message":{"message_id":42,"from":{"id":7001},"text":"/status"}}
                """);
        assertEquals("42", tgEvt.externalMessageId());
        assertEquals("7001", tgEvt.senderId());
        assertEquals("/status", tgEvt.contentText());
        assertEquals(4096, telegram.maxMessageChars());

        var dcEvt = discord.normalizeWebhook("""
                {"id":"dc_1","author":{"id":"usr_dc"},"content":"ping","attachments":[{"url":"https://cdn/a.png"}]}
                """);
        assertEquals("dc_1", dcEvt.externalMessageId());
        assertEquals("usr_dc", dcEvt.senderId());
        assertEquals("ping", dcEvt.contentText());
        assertEquals(2000, discord.maxMessageChars());
    }

    @Test
    void feishuAndTelegramDeliverOverHttpWhenCredentialsProvidedAndFallbackToSimulated() throws Exception {
        var feishuBinding = new ImBinding("b_fs", "a1", "feishu", "oc_123", "s1", null, null, null, true, 1L, 1L);
        var simFeishu = feishu.sendMessage(feishuBinding, "", "hello", null);
        assertEquals("simulated", simFeishu.status());
        assertTrue(simFeishu.delivered());

        var tgBinding = new ImBinding("b_tg", "a1", "telegram", "998877", "s1", null, null, null, true, 1L, 1L);
        var simTg = telegram.sendMessage(tgBinding, "", "hello", null);
        assertEquals("simulated", simTg.status());
        assertTrue(simTg.delivered());

        AtomicReference<String> capturedWebhookBody = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        int port = server.getAddress().getPort();
        server.createContext("/feishu-hook", ex -> {
            byte[] bytes = ex.getRequestBody().readAllBytes();
            capturedWebhookBody.set(new String(bytes, StandardCharsets.UTF_8));
            byte[] resp = "{\"code\":0,\"msg\":\"ok\",\"data\":{\"message_id\":\"om_live_1\"}}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/bot123:abc/getMe", ex -> {
            byte[] resp = "{\"ok\":true,\"result\":{\"id\":123,\"is_bot\":true,\"username\":\"mateone_test_bot\"}}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/bot123:abc/sendMessage", ex -> {
            byte[] resp = "{\"ok\":true,\"result\":{\"message_id\":555}}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.start();
        try {
            String feishuCreds = "{\"webhookUrl\":\"http://127.0.0.1:" + port + "/feishu-hook\",\"secret\":\"sec123\"}";
            var liveFeishu = feishu.sendMessage(feishuBinding, feishuCreds, "Deploy complete", null);
            assertTrue(liveFeishu.delivered());
            assertEquals("delivered", liveFeishu.status());
            assertEquals("om_live_1", liveFeishu.externalMessageId());
            assertTrue(capturedWebhookBody.get().contains("\"sign\""));
            assertTrue(capturedWebhookBody.get().contains("Deploy complete"));

            String tgCreds = "{\"botToken\":\"123:abc\",\"apiBase\":\"http://127.0.0.1:" + port + "\"}";
            var tgConn = telegram.testConnection(tgBinding, tgCreds);
            assertTrue(tgConn.ok());
            assertTrue(tgConn.detail().contains("@mateone_test_bot"));

            var liveTg = telegram.sendMessage(tgBinding, tgCreds, "Build green", null);
            assertTrue(liveTg.delivered());
            assertEquals("delivered", liveTg.status());
            assertEquals("555", liveTg.externalMessageId());
        } finally {
            server.stop(0);
        }
    }
}
