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
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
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
    private final IMessageAdapter imessage = new IMessageAdapter(mapper);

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
        assertEquals("simulated", sent.status());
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

    @Test
    void dingTalkWeComSlackDiscordWeChatLiveHttpAndIMessageContract() throws Exception {
        AtomicReference<String> dingQuery = new AtomicReference<>("");
        AtomicReference<String> slackAuthHeader = new AtomicReference<>("");
        AtomicReference<String> discordWebhookBody = new AtomicReference<>("");
        AtomicReference<String> wechatToken = new AtomicReference<>("");

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        int port = server.getAddress().getPort();
        server.createContext("/ding-hook", ex -> {
            dingQuery.set(ex.getRequestURI().getQuery() == null ? "" : ex.getRequestURI().getQuery());
            byte[] resp = "{\"errcode\":0,\"errmsg\":\"ok\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/wecom-hook", ex -> {
            byte[] resp = "{\"errcode\":0,\"errmsg\":\"ok\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/api/auth.test", ex -> {
            slackAuthHeader.set(ex.getRequestHeaders().getFirst("Authorization"));
            byte[] resp = "{\"ok\":true,\"team\":\"MateOne\",\"user\":\"mateone_bot\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/api/chat.postMessage", ex -> {
            byte[] resp = "{\"ok\":true,\"ts\":\"170000.99\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/users/@me", ex -> {
            byte[] resp = "{\"id\":\"99\",\"username\":\"MateDiscord\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/discord-hook", ex -> {
            discordWebhookBody.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] resp = "{\"id\":\"dc_live_88\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/ilink-gw", ex -> {
            wechatToken.set(ex.getRequestHeaders().getFirst("Authorization"));
            byte[] resp = "{\"ok\":true}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });

        server.start();
        try {
            var dtBinding = new ImBinding("b_dt", "a1", "dingtalk", "Alerts", "s1", null, null, null, true, 1L, 1L);
            String dtCreds = "{\"webhookUrl\":\"http://127.0.0.1:" + port + "/ding-hook\",\"secret\":\"SECdemo\"}";
            assertTrue(dingtalk.testConnection(dtBinding, dtCreds).ok());
            var dtRes = dingtalk.sendMessage(dtBinding, dtCreds, "Alert", null);
            assertEquals("delivered", dtRes.status());
            assertTrue(dingQuery.get().contains("timestamp="));
            assertTrue(dingQuery.get().contains("sign="));

            var wcBinding = new ImBinding("b_wc", "a1", "wecom", "Team", "s1", null, null, null, true, 1L, 1L);
            var wcRes = wecom.sendMessage(wcBinding, "http://127.0.0.1:" + port + "/wecom-hook", "WeCom OK", null);
            assertEquals("delivered", wcRes.status());

            var slBinding = new ImBinding("b_sl", "a1", "slack", "C123", "s1", null, null, null, true, 1L, 1L);
            String slCreds = "{\"botToken\":\"xoxb-demo\",\"apiBase\":\"http://127.0.0.1:" + port + "\"}";
            var slConn = slack.testConnection(slBinding, slCreds);
            assertTrue(slConn.ok());
            assertTrue(slConn.detail().contains("MateOne"));
            assertEquals("Bearer xoxb-demo", slackAuthHeader.get());
            var slSent = slack.sendMessage(slBinding, slCreds, "Slack OK", null);
            assertEquals("delivered", slSent.status());

            var dcBinding = new ImBinding("b_dc", "a1", "discord", "1234", "s1", null, null, null, true, 1L, 1L);
            String dcTokCreds = "{\"botToken\":\"a.b.c\",\"apiBase\":\"http://127.0.0.1:" + port + "\"}";
            var dcConn = discord.testConnection(dcBinding, dcTokCreds);
            assertTrue(dcConn.ok());
            assertTrue(dcConn.detail().contains("@MateDiscord"));
            var dcSent = discord.sendMessage(dcBinding, "http://127.0.0.1:" + port + "/discord-hook", "Discord OK", null);
            assertEquals("delivered", dcSent.status());
            assertTrue(discordWebhookBody.get().contains("Discord OK"));

            var wxBinding = new ImBinding("b_wx", "a1", "wechat", "wx_room", "s1", null, null, "c1", true, 1L, 1L);
            String wxCreds = "{\"gatewayUrl\":\"http://127.0.0.1:" + port + "/ilink-gw\",\"token\":\"ilk_tok\"}";
            var wxSent = wechat.sendMessage(wxBinding, wxCreds, "WeChat iLink OK", null);
            assertEquals("delivered", wxSent.status());
            assertEquals("Bearer ilk_tok", wechatToken.get());

            var imBinding = new ImBinding("b_im", "a1", "imessage", "+8613800138000", "s1", null, null, null, true, 1L, 1L);
            assertEquals("imessage", imessage.platform());
            assertEquals("simulated", imessage.sendMessage(imBinding, "", "iMessage Sim", null).status());
            assertTrue(imessage.testConnection(imBinding, "").ok());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void feishuClassifiesMissingSendPermissionAndNormalizesMentionsAndThreadContext() throws Exception {
        String mentionPayload = """
                {
                  "header": { "event_id": "evt_group_1" },
                  "event": {
                    "sender": { "sender_id": { "open_id": "ou_sender" } },
                    "message": {
                      "message_id": "om_grp_1",
                      "root_id": "om_root_0",
                      "parent_id": "om_parent_0",
                      "thread_id": "omt_thread_1",
                      "chat_id": "oc_chat_1",
                      "chat_type": "group",
                      "content": "{\\"text\\":\\"@_user_1  please review PR #42\\"}",
                      "mentions": [
                        { "key": "@_user_1", "name": "MateOneBot", "id": { "open_id": "ou_bot_1" } }
                      ]
                    }
                  }
                }
                """;
        var norm = feishu.normalizeWebhook(mentionPayload);
        assertEquals("om_grp_1", norm.externalMessageId());
        assertEquals("ou_sender", norm.senderId());
        assertEquals("@MateOneBot please review PR #42", norm.contentText());
        assertNotNull(norm.attachmentsJson());
        assertTrue(norm.attachmentsJson().contains("\"rootId\":\"om_root_0\""));
        assertTrue(norm.attachmentsJson().contains("\"parentId\":\"om_parent_0\""));
        assertTrue(norm.attachmentsJson().contains("\"threadId\":\"omt_thread_1\""));
        assertTrue(norm.attachmentsJson().contains("MateOneBot"));

        AtomicInteger openApiSendAttempts = new AtomicInteger(0);
        AtomicReference<String> nextOpenApiErrorJson = new AtomicReference<>(
                "{\"code\":99991672,\"msg\":\"Access denied. One of the following scopes is required: [im:message:send_as_bot]\"}"
        );
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        int port = server.getAddress().getPort();
        server.createContext("/open-apis/auth/v3/tenant_access_token/internal", ex -> {
            byte[] resp = "{\"code\":0,\"tenant_access_token\":\"t-mock-token\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/open-apis/im/v1/messages", ex -> {
            openApiSendAttempts.incrementAndGet();
            byte[] resp = nextOpenApiErrorJson.get().getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(403, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.createContext("/feishu-hook", ex -> {
            byte[] resp = "{\"code\":19021,\"msg\":\"sign match fail or timestamp is not within one hour from current time\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, resp.length);
            ex.getResponseBody().write(resp);
            ex.close();
        });
        server.start();
        try {
            var binding = new ImBinding("b_fs", "a1", "feishu", "oc_chat_1", "s1", "bot_1", null, null, true, 1L, 1L);
            String creds = "{\"appId\":\"cli_demo\",\"appSecret\":\"sec_demo\",\"apiBase\":\"http://127.0.0.1:" + port + "\"}";
            var res = feishu.sendMessage(binding, creds, "Hello team", null);
            assertFalse(res.delivered());
            assertEquals("permission_denied", res.status());
            assertTrue(res.detailJson().contains("\"scope\":\"app\""));
            assertTrue(res.detailJson().contains("\"permanent\":true"));
            assertTrue(res.detailJson().contains("im:message:send_as_bot"));

            // Per-chat refusal 230027 must stay scoped to chat rather than app-wide permission_denied
            nextOpenApiErrorJson.set("{\"code\":230027,\"msg\":\"no send permission in chat\"}");
            var chatRes = feishu.sendMessage(binding, creds, "Hello restricted chat", null);
            assertFalse(chatRes.delivered());
            assertEquals("chat_permission_denied", chatRes.status());
            assertTrue(chatRes.detailJson().contains("\"scope\":\"chat\""));

            // Webhook sign error 19021 must be classified as permanent permission_denied
            String whCreds = "{\"webhookUrl\":\"http://127.0.0.1:" + port + "/feishu-hook\",\"secret\":\"sec_wrong\"}";
            var whRes = feishu.sendMessage(binding, whCreds, "Hello hook", null);
            assertFalse(whRes.delivered());
            assertEquals("permission_denied", whRes.status());
            assertTrue(whRes.detailJson().contains("\"scope\":\"webhook\""));

            // Also verify ImGatewayApplicationService persists detailJson and short-circuits remaining chunks
            nextOpenApiErrorJson.set("{\"code\":99991672,\"msg\":\"Access denied\"}");
            var repo = new vip.mate.mateone.domain.im.ImGatewayRepository() {
                @Override public ImBinding saveBinding(ImBinding b) { return b; }
                @Override public Optional<ImBinding> findBindingByIdAndAccountId(String id, String accountId) {
                    return Optional.of(new ImBinding(id, accountId, "feishu", "oc_chat_1", "s1", "bot_1", creds, null, true, 1L, 1L));
                }
                @Override public Optional<ImBinding> findBindingByAccountPlatformChannel(String a, String p, String c) { return Optional.empty(); }
                @Override public List<ImBinding> findBindingsByAccountId(String a, String p) { return List.of(); }
                @Override public void deleteBindingByIdAndAccountId(String id, String a) {}
                @Override public vip.mate.mateone.domain.im.ImMessage saveMessage(vip.mate.mateone.domain.im.ImMessage m) { return m; }
                @Override public List<vip.mate.mateone.domain.im.ImMessage> findMessagesByBindingId(String b) { return List.of(); }
            };
            vip.mate.mateone.application.port.SecretVaultPort passThroughVault = new vip.mate.mateone.application.port.SecretVaultPort() {
                @Override public String encrypt(String plaintext) { return plaintext; }
                @Override public String decrypt(String ciphertext) { return ciphertext; }
                @Override public String mask(String plaintext) { return "***"; }
            };
            var service = new vip.mate.mateone.application.im.ImGatewayApplicationService(repo, passThroughVault, List.of(feishu));
            openApiSendAttempts.set(0);
            var outMsgs = service.sendOutboundMessage("a1", "b_fs",
                    new vip.mate.mateone.application.im.ImGatewayApplicationService.OutboundMessageCommand(
                            "Line one exceeds chunk limit\nLine two would be chunk two\nLine three chunk three", null, 25));
            assertEquals(1, openApiSendAttempts.get(), "Expected chunked outbound to stop after permanent permission_denied failure");
            assertEquals(1, outMsgs.size());
            assertEquals("permission_denied", outMsgs.get(0).status());
            assertNotNull(outMsgs.get(0).attachmentsJson());
            assertTrue(outMsgs.get(0).attachmentsJson().contains("\"errorCode\":99991672"));
            assertTrue(outMsgs.get(0).attachmentsJson().contains("im:message:send_as_bot"));
        } finally {
            server.stop(0);
        }
    }
}
