package vip.mate.mateone.interfaces;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.im.OfficialImRoutingApplicationService;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class Phase3SharingAndOfficialImRoutingTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MateOneProperties properties;

    private record AuthSession(String accountId, String accessToken) {
    }

    private AuthSession register(String prefix) throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String username = prefix + "_" + suffix;
        String email = username + "@mate.vip";
        var res = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "%s",
                                  "email": "%s",
                                  "password": "Password!123",
                                  "displayName": "%s"
                                }
                                """.formatted(username, email, username)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return new AuthSession(
                json.at("/data/profile/id").asText(),
                json.at("/data/accessToken").asText()
        );
    }

    private String signImWebhook(String body) {
        return "sha256=" + OfficialImRoutingApplicationService.computeHmacSha256Hex(
                properties.getIm().getOfficialWebhookSecret(), body
        );
    }

    @Test
    void threeWayCloudSharingProviderQuotaGuestClaimAndRevoke() throws Exception {
        AuthSession owner = register("share_owner");
        AuthSession teammate = register("share_member");

        // 1. Create provider_share with quota cap and guestAllowed=false
        var createRes = mockMvc.perform(post("/api/v1/sharing/grants")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "grantType": "provider_share",
                                  "resourceId": "model-gpt-shared",
                                  "resourceName": "Team GPT Pool",
                                  "permissions": ["invoke"],
                                  "guestAllowed": false,
                                  "quotaLimitUsdMicros": 1000000,
                                  "maxUses": 1,
                                  "ttlSeconds": 3600
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.grant.grantType").value("provider_share"))
                .andExpect(jsonPath("$.data.inviteToken").isNotEmpty())
                .andExpect(jsonPath("$.data.joinUrl").isNotEmpty())
                .andReturn();
        JsonNode createNode = objectMapper.readTree(createRes.getResponse().getContentAsString());
        String grantId = createNode.at("/data/grant/id").asText();
        String inviteToken = createNode.at("/data/inviteToken").asText();

        // 2. Public preview works without auth
        mockMvc.perform(get("/api/v1/sharing/invitations/" + inviteToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.grantType").value("provider_share"))
                .andExpect(jsonPath("$.data.resourceId").value("model-gpt-shared"))
                .andExpect(jsonPath("$.data.guestAllowed").value(false));

        // 3. Anonymous guest claim blocked when guestAllowed=false -> 401
        mockMvc.perform(post("/api/v1/sharing/invitations/" + inviteToken + "/claim"))
                .andExpect(status().isUnauthorized());

        // 4. Authenticated teammate claims grant
        mockMvc.perform(post("/api/v1/sharing/invitations/" + inviteToken + "/claim")
                        .header("Authorization", "Bearer " + teammate.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("claimed"))
                .andExpect(jsonPath("$.data.granteeAccountId").value(teammate.accountId()));

        mockMvc.perform(get("/api/v1/sharing/grants/received")
                        .header("Authorization", "Bearer " + teammate.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(grantId));

        // 5. Authorize within quota succeeds
        mockMvc.perform(post("/api/v1/sharing/authorize")
                        .header("Authorization", "Bearer " + teammate.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "grantType": "provider_share",
                                  "resourceId": "model-gpt-shared",
                                  "requiredPermission": "invoke",
                                  "consumeQuotaUsdMicros": 600000
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.allowed").value(true))
                .andExpect(jsonPath("$.data.remainingQuotaUsdMicros").value(400000));

        // 6. Exceeding quota returns 409 Conflict
        mockMvc.perform(post("/api/v1/sharing/authorize")
                        .header("Authorization", "Bearer " + teammate.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "grantType": "provider_share",
                                  "resourceId": "model-gpt-shared",
                                  "requiredPermission": "invoke",
                                  "consumeQuotaUsdMicros": 500000
                                }
                                """))
                .andExpect(status().isConflict());

        // 7. Revoke blocks subsequent access -> 403 Forbidden
        mockMvc.perform(post("/api/v1/sharing/grants/" + grantId + "/revoke")
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("revoked"));

        mockMvc.perform(post("/api/v1/sharing/authorize")
                        .header("Authorization", "Bearer " + teammate.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "grantType": "provider_share",
                                  "resourceId": "model-gpt-shared",
                                  "requiredPermission": "invoke",
                                  "consumeQuotaUsdMicros": 1000
                                }
                                """))
                .andExpect(status().isForbidden());

        // 8. shared_task with guestAllowed=true allows anonymous claim
        var taskGrantRes = mockMvc.perform(post("/api/v1/sharing/grants")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "grantType": "shared_task",
                                  "resourceId": "sess_collab_01",
                                  "resourceName": "Incident Triage",
                                  "permissions": ["read", "comment"],
                                  "guestAllowed": true,
                                  "maxUses": 2
                                }
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String taskToken = objectMapper.readTree(taskGrantRes.getResponse().getContentAsString())
                .at("/data/inviteToken").asText();

        mockMvc.perform(post("/api/v1/sharing/invitations/" + taskToken + "/claim"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.usedCount").value(1))
                .andExpect(jsonPath("$.data.status").value("active"));
    }

    @Test
    void botDeviceBindingEnforcesMonotonicMigrationEpoch() throws Exception {
        AuthSession owner = register("bot_owner");
        String botId = "bot_ops_" + UUID.randomUUID().toString().substring(0, 8);

        // Initial bind at epoch 5 -> dev_A
        mockMvc.perform(put("/api/v1/bots/" + botId + "/device-binding")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"deviceId": "dev_A", "migrationEpoch": 5}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.staleIgnored").value(false))
                .andExpect(jsonPath("$.data.binding.deviceId").value("dev_A"))
                .andExpect(jsonPath("$.data.binding.migrationEpoch").value(5));

        // Migrate at epoch 7 -> dev_B
        mockMvc.perform(put("/api/v1/bots/" + botId + "/device-binding")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"deviceId": "dev_B", "migrationEpoch": 7}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.staleIgnored").value(false))
                .andExpect(jsonPath("$.data.binding.deviceId").value("dev_B"))
                .andExpect(jsonPath("$.data.binding.previousDeviceId").value("dev_A"))
                .andExpect(jsonPath("$.data.binding.migrationEpoch").value(7));

        // Stale replay at epoch 6 -> ignored, binding stays dev_B @ 7
        mockMvc.perform(put("/api/v1/bots/" + botId + "/device-binding")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"deviceId": "dev_A", "migrationEpoch": 6}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.staleIgnored").value(true))
                .andExpect(jsonPath("$.data.binding.deviceId").value("dev_B"))
                .andExpect(jsonPath("$.data.binding.migrationEpoch").value(7));

        // Verify resolve endpoint returns current winner
        mockMvc.perform(get("/api/v1/bots/" + botId + "/device-binding")
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deviceId").value("dev_B"))
                .andExpect(jsonPath("$.data.migrationEpoch").value(7));
    }

    @Test
    void officialImRoutingPolicyDedupDeviceCommandCardActionOfflineFallbackAndTaptap() throws Exception {
        AuthSession user = register("im_router");
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String extUser = "ou_user_" + suffix;
        String extChat = "oc_group_" + suffix;

        // 1. Register online device with remoteControlEnabled=true
        var devRes = mockMvc.perform(post("/api/v1/devices")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "deviceName": "RouterHostMac",
                                  "platform": "macos",
                                  "remoteControlEnabled": true,
                                  "remoteDesktopEnabled": false
                                }
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String deviceId = objectMapper.readTree(devRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/devices/" + deviceId + "/heartbeat")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"online\":true,\"busy\":false}"))
                .andExpect(status().isOk());

        // 2. Link external Feishu identity -> user with preferredDeviceId
        mockMvc.perform(post("/api/v1/im/identity-links")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "platform": "feishu",
                                  "externalUserId": "%s",
                                  "externalDisplayName": "Ops Lead",
                                  "preferredDeviceId": "%s"
                                }
                                """.formatted(extUser, deviceId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.preferredDeviceId").value(deviceId));

        // 3. Configure per-chat group policy (mention + allowlist + topicMode)
        mockMvc.perform(put("/api/v1/im/chat-policies")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "platform": "feishu",
                                  "externalChatId": "%s",
                                  "chatType": "group",
                                  "triggerMode": "mention",
                                  "allowedSenderIds": "%s",
                                  "allowLegacyMembers": true,
                                  "topicModeEnabled": true
                                }
                                """.formatted(extChat, extUser)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.triggerMode").value("mention"))
                .andExpect(jsonPath("$.data.topicModeEnabled").value(true));

        // 4. Invalid signature -> 401
        String badBody = """
                {"externalChatId":"%s","externalMessageId":"msg_bad_%s","externalSenderId":"%s","promptText":"ping","mentioned":true}
                """.formatted(extChat, suffix, extUser);
        mockMvc.perform(post("/api/v1/im/official/webhooks/feishu")
                        .header("X-Im-Signature", "sha256=deadbeef")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(badBody))
                .andExpect(status().isUnauthorized());

        // 5. Group message without mention -> denied_policy
        String noMentionBody = """
                {"externalChatId":"%s","externalMessageId":"msg_nom_%s","externalSenderId":"%s","promptText":"chatter","mentioned":false}
                """.formatted(extChat, suffix, extUser);
        mockMvc.perform(post("/api/v1/im/official/webhooks/feishu")
                        .header("X-Im-Signature", signImWebhook(noMentionBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(noMentionBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.dispatch.status").value("denied_policy"))
                .andExpect(jsonPath("$.data.dispatch.detail").value("mention_required"));

        // 6. Unauthorized non-legacy sender with mention -> denied_policy
        String strangerBody = """
                {"externalChatId":"%s","externalMessageId":"msg_str_%s","externalSenderId":"ou_stranger_%s","promptText":"hack","mentioned":true,"legacyMember":false}
                """.formatted(extChat, suffix, suffix);
        mockMvc.perform(post("/api/v1/im/official/webhooks/feishu")
                        .header("X-Im-Signature", signImWebhook(strangerBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(strangerBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.dispatch.status").value("denied_policy"))
                .andExpect(jsonPath("$.data.dispatch.detail").value("sender_not_in_allowlist"));

        // 7. Valid mentioned message -> dispatches real DeviceControlCommand
        String okBody = """
                {"externalChatId":"%s","externalMessageId":"msg_ok_%s","externalSenderId":"%s","promptText":"Check prod CPU","mentioned":true}
                """.formatted(extChat, suffix, extUser);
        var dispRes = mockMvc.perform(post("/api/v1/im/official/webhooks/feishu")
                        .header("X-Im-Signature", signImWebhook(okBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(okBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deduplicated").value(false))
                .andExpect(jsonPath("$.data.dispatch.status").value("dispatched"))
                .andExpect(jsonPath("$.data.dispatch.targetDeviceId").value(deviceId))
                .andExpect(jsonPath("$.data.dispatch.deviceCommandId").isNotEmpty())
                .andReturn();
        String cmdId = objectMapper.readTree(dispRes.getResponse().getContentAsString())
                .at("/data/dispatch/deviceCommandId").asText();

        // 8. Verify DeviceControlCommand is in device's pending queue
        mockMvc.perform(get("/api/v1/harness/devices/" + deviceId + "/commands/pending")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(cmdId))
                .andExpect(jsonPath("$.data[0].commandType").value("im.execute_task"));

        // 9. Duplicate externalMessageId deduplicates idempotently
        mockMvc.perform(post("/api/v1/im/official/webhooks/feishu")
                        .header("X-Im-Signature", signImWebhook(okBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(okBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deduplicated").value(true))
                .andExpect(jsonPath("$.data.dispatch.deviceCommandId").value(cmdId));

        // 10. Interactive card callback queues im.card_action
        String cardBody = """
                {"externalChatId":"%s","externalMessageId":"msg_card_%s","externalSenderId":"%s","actionId":"approve_deploy","actionPayloadJson":"{\\"env\\":\\"prod\\"}"}
                """.formatted(extChat, suffix, extUser);
        mockMvc.perform(post("/api/v1/im/official/webhooks/feishu/card-action")
                        .header("X-Im-Signature", signImWebhook(cardBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(cardBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.dispatch.status").value("dispatched"))
                .andExpect(jsonPath("$.data.dispatch.detail").value("im.card_action"));

        // 11. Disconnect device -> offline fallback records queued_offline + creates notification
        mockMvc.perform(post("/api/v1/devices/" + deviceId + "/disconnect")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk());

        String offBody = """
                {"externalChatId":"%s","externalMessageId":"msg_off_%s","externalSenderId":"%s","promptText":"Run nightly backup","mentioned":true}
                """.formatted(extChat, suffix, extUser);
        mockMvc.perform(post("/api/v1/im/official/webhooks/feishu")
                        .header("X-Im-Signature", signImWebhook(offBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(offBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.dispatch.status").value("queued_offline"));

        mockMvc.perform(get("/api/v1/notifications")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].category").value("im_offline"));

        // 12. TapTap official platform webhook works (unlinked sender logged cleanly)
        String tapBody = """
                {"externalChatId":"tap_room_%s","externalMessageId":"tap_msg_%s","externalSenderId":"tap_u_%s","promptText":"Hello from TapTap"}
                """.formatted(suffix, suffix, suffix);
        mockMvc.perform(post("/api/v1/im/official/webhooks/taptap")
                        .header("X-Im-Signature", signImWebhook(tapBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(tapBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.dispatch.platform").value("taptap"))
                .andExpect(jsonPath("$.data.dispatch.status").value("unlinked_sender"));
    }
}
