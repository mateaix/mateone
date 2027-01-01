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
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;

import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class Phase4PublishingRelayOpsTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AccountRepository accountRepository;

    private record AuthSession(String accountId, String accessToken) {
    }

    private AuthSession register(String prefix, boolean promoteAdmin) throws Exception {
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
        String accountId = json.at("/data/profile/id").asText();
        if (promoteAdmin) {
            Account acc = accountRepository.findById(accountId).orElseThrow();
            accountRepository.save(new Account(
                    acc.id(), acc.username(), acc.email(), acc.passwordHash(), acc.displayName(),
                    acc.region(), acc.locale(), acc.themeMode(), acc.themeId(), acc.skipLoginLocal(),
                    acc.status(), "admin", acc.createdAt(), acc.updatedAt(), acc.tokenVersion()
            ));
            var loginRes = mockMvc.perform(post("/api/v1/auth/login")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"username": "%s", "password": "Password!123"}
                                    """.formatted(username)))
                    .andExpect(status().isOk())
                    .andReturn();
            json = objectMapper.readTree(loginRes.getResponse().getContentAsString());
        }
        return new AuthSession(accountId, json.at("/data/accessToken").asText());
    }

    @Test
    void artifactPublishingRevisionsPasscodeVisibilityRollbackAndUnpublish() throws Exception {
        AuthSession owner = register("art_owner", false);
        AuthSession outsider = register("art_other", false);
        String slug = "ops-report-" + UUID.randomUUID().toString().substring(0, 8);

        // 1. Publish v1 (public + passcode)
        var v1Res = mockMvc.perform(post("/api/v1/artifacts")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "slug": "%s",
                                  "title": "Weekly Ops Report",
                                  "summary": "V1 summary",
                                  "contentType": "text/html",
                                  "visibility": "public",
                                  "passcode": "secret42",
                                  "contentBody": "<h1>Ops Report v1</h1>",
                                  "changelog": "Initial report"
                                }
                                """.formatted(slug)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.artifact.currentRevision").value(1))
                .andExpect(jsonPath("$.data.artifact.passcodeProtected").value(true))
                .andReturn();
        String artifactId = objectMapper.readTree(v1Res.getResponse().getContentAsString())
                .at("/data/artifact/id").asText();

        // 2. Public GET without or with wrong passcode -> 401
        mockMvc.perform(get("/api/v1/artifacts/public/" + slug))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/artifacts/public/" + slug)
                        .header("X-Artifact-Passcode", "wrongpass"))
                .andExpect(status().isUnauthorized());

        // 3. Public GET with valid passcode -> 200 + ETag + viewCount=1
        mockMvc.perform(get("/api/v1/artifacts/public/" + slug)
                        .header("X-Artifact-Passcode", "secret42"))
                .andExpect(status().isOk())
                .andExpect(header().exists("ETag"))
                .andExpect(jsonPath("$.data.contentBody").value("<h1>Ops Report v1</h1>"))
                .andExpect(jsonPath("$.data.viewCount").value(1));

        // 4. Publish v2 on same slug
        mockMvc.perform(post("/api/v1/artifacts")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "slug": "%s",
                                  "title": "Weekly Ops Report",
                                  "visibility": "public",
                                  "contentBody": "<h1>Ops Report v2</h1>",
                                  "changelog": "Added latency chart"
                                }
                                """.formatted(slug)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.artifact.currentRevision").value(2));

        mockMvc.perform(get("/api/v1/artifacts/" + artifactId + "/revisions")
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2));

        // 5. Rollback to rev 1 -> creates rev 3 with v1 content
        mockMvc.perform(post("/api/v1/artifacts/" + artifactId + "/rollback")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"revisionNumber\": 1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.currentRevision").value(3));

        mockMvc.perform(get("/api/v1/artifacts/public/" + slug)
                        .header("X-Artifact-Passcode", "secret42"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.currentRevision").value(3))
                .andExpect(jsonPath("$.data.contentBody").value("<h1>Ops Report v1</h1>"))
                .andExpect(jsonPath("$.data.viewCount").value(2));

        // 6. Private artifact blocks anonymous & outsider, allows owner
        String privSlug = "priv-" + UUID.randomUUID().toString().substring(0, 8);
        mockMvc.perform(post("/api/v1/artifacts")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "slug": "%s",
                                  "title": "Internal Postmortem",
                                  "visibility": "private",
                                  "contentBody": "<p>Sensitive</p>"
                                }
                                """.formatted(privSlug)))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/artifacts/public/" + privSlug))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/artifacts/public/" + privSlug)
                        .header("Authorization", "Bearer " + outsider.accessToken()))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/artifacts/public/" + privSlug)
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk());

        // 7. Unpublish -> public GET returns 404
        mockMvc.perform(post("/api/v1/artifacts/" + artifactId + "/unpublish")
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("unpublished"));

        mockMvc.perform(get("/api/v1/artifacts/public/" + slug)
                        .header("X-Artifact-Passcode", "secret42"))
                .andExpect(status().isNotFound());
    }

    @Test
    void collabRelaySessionBrokerEnforcesAuthCapacityAndClose() throws Exception {
        AuthSession owner = register("rly_owner", false);
        AuthSession peer1 = register("rly_peer1", false);
        AuthSession peer2 = register("rly_peer2", false);

        var devRes = mockMvc.perform(post("/api/v1/devices")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"deviceName":"CollabHostMac","platform":"macos","remoteControlEnabled":true}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String deviceId = objectMapper.readTree(devRes.getResponse().getContentAsString()).at("/data/id").asText();

        // Open relay session with maxPeers=2, allowGuests=false
        var openRes = mockMvc.perform(post("/api/v1/collab/relay/sessions")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "deviceId": "%s",
                                  "e2eeKeyFingerprint": "sha256:abcdef0123456789",
                                  "allowGuests": false,
                                  "maxPeers": 2
                                }
                                """.formatted(deviceId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("host"))
                .andExpect(jsonPath("$.data.ephemeralToken").isNotEmpty())
                .andExpect(jsonPath("$.data.session.activePeers").value(1))
                .andReturn();
        JsonNode openNode = objectMapper.readTree(openRes.getResponse().getContentAsString());
        String sessionId = openNode.at("/data/session/id").asText();
        String roomId = openNode.at("/data/session/roomId").asText();

        // Anonymous join blocked when allowGuests=false -> 401
        mockMvc.perform(post("/api/v1/collab/relay/rooms/" + roomId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isUnauthorized());

        // Authenticated teammate join succeeds -> activePeers=2
        mockMvc.perform(post("/api/v1/collab/relay/rooms/" + roomId + "/join")
                        .header("Authorization", "Bearer " + peer1.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientDeviceName\":\"Peer1Mac\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("guest"))
                .andExpect(jsonPath("$.data.session.activePeers").value(2));

        // Third peer exceeds maxPeers=2 -> 409
        mockMvc.perform(post("/api/v1/collab/relay/rooms/" + roomId + "/join")
                        .header("Authorization", "Bearer " + peer2.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientDeviceName\":\"Peer2Mac\"}"))
                .andExpect(status().isConflict());

        // Close session -> subsequent join returns 409
        mockMvc.perform(post("/api/v1/collab/relay/sessions/" + sessionId + "/close")
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("closed"));

        mockMvc.perform(post("/api/v1/collab/relay/rooms/" + roomId + "/join")
                        .header("Authorization", "Bearer " + peer1.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict());
    }

    @Test
    void feedbackTelemetryAndCloudToolFreeTierPlusWalletMetering() throws Exception {
        AuthSession user = register("ops_user", false);
        AuthSession admin = register("ops_admin", true);

        // 1. Diagnostic feedback submit -> non-admin triage 403 -> admin triage 200
        var repRes = mockMvc.perform(post("/api/v1/feedback/reports")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "category": "bug",
                                  "severity": "high",
                                  "appVersion": "0.3.4",
                                  "platform": "macos",
                                  "title": "Terminal resize jitter",
                                  "description": "Occurs when toggling split pane",
                                  "diagnosticsJson": "{\\"cols\\":120}"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("open"))
                .andReturn();
        String reportId = objectMapper.readTree(repRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/feedback/reports/" + reportId + "/triage")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"resolved\",\"resolutionNote\":\"Fixed\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/feedback/reports/" + reportId + "/triage")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"resolved\",\"resolutionNote\":\"Patched in 0.3.4\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("resolved"));

        // 2. Telemetry batch ingest + summary
        mockMvc.perform(post("/api/v1/telemetry/events")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "events": [
                                    {"eventName":"session.start","appVersion":"0.3.4","platform":"macos","success":true,"latencyMs":120},
                                    {"eventName":"tool.exec","appVersion":"0.3.4","platform":"macos","success":true,"latencyMs":80},
                                    {"eventName":"tool.exec","appVersion":"0.3.4","platform":"macos","success":false,"latencyMs":400}
                                  ]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.accepted").value(3));

        mockMvc.perform(get("/api/v1/telemetry/summary?lookbackHours=24")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalEvents").value(3))
                .andExpect(jsonPath("$.data.errorCount").value(1));

        // 3. Cloud tool metering: image_gen (5 free/day, 40,000 micros/unit)
        String idem = "idem-img-" + UUID.randomUUID().toString().substring(0, 8);
        var m1 = mockMvc.perform(post("/api/v1/cloud-tools/meter")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", idem)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"toolName\":\"image_gen\",\"units\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deduplicated").value(false))
                .andExpect(jsonPath("$.data.usageLog.freeTierUsed").value(true))
                .andExpect(jsonPath("$.data.usageLog.billableCostUsdMicros").value(0))
                .andExpect(jsonPath("$.data.remainingFreeUnitsToday").value(0))
                .andReturn();
        long initialBalance = objectMapper.readTree(m1.getResponse().getContentAsString())
                .at("/data/walletBalanceUsdMicros").asLong();

        // Duplicate Idempotency-Key does not double count
        mockMvc.perform(post("/api/v1/cloud-tools/meter")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", idem)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"toolName\":\"image_gen\",\"units\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deduplicated").value(true));

        // Next 3 units are billed: 3 * 40,000 = 120,000 micros
        mockMvc.perform(post("/api/v1/cloud-tools/meter")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("Idempotency-Key", "idem-img-paid-" + UUID.randomUUID().toString().substring(0, 8))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"toolName\":\"image_gen\",\"units\":3}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.usageLog.freeTierUsed").value(false))
                .andExpect(jsonPath("$.data.usageLog.billableCostUsdMicros").value(120000))
                .andExpect(jsonPath("$.data.walletBalanceUsdMicros").value(initialBalance - 120000));

        mockMvc.perform(get("/api/v1/cloud-tools/usage")
                        .header("Authorization", "Bearer " + user.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.tools[?(@.toolName=='image_gen')].totalUnits").value(8))
                .andExpect(jsonPath("$.data.tools[?(@.toolName=='image_gen')].totalBilledUsdMicros").value(120000));
    }
}
