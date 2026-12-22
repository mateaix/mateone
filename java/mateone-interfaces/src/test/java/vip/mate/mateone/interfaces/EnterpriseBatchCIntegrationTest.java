package vip.mate.mateone.interfaces;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.im.ImGatewayApplicationService;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class EnterpriseBatchCIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private ImGatewayApplicationService imGatewayService;

    @Autowired
    private EnterpriseStateRepository enterpriseStateRepository;

    private record RegisteredUser(String accountId, String accessToken) {
    }

    private RegisteredUser registerUser(String prefix) throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String username = prefix + "_" + suffix;
        var res = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "%s",
                                  "email": "%s@example.com",
                                  "password": "StrongPassword!123",
                                  "displayName": "%s",
                                  "region": "global"
                                }
                                """.formatted(username, username, username)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return new RegisteredUser(
                json.at("/data/profile/id").asText(),
                json.at("/data/accessToken").asText()
        );
    }

    private String createTenant(RegisteredUser owner) throws Exception {
        String slug = "batchc-" + UUID.randomUUID().toString().substring(0, 8);
        var res = mockMvc.perform(post("/api/v1/tenants")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "BatchC Corp",
                                  "slug": "%s",
                                  "plan": "enterprise"
                                }
                                """.formatted(slug)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .at("/data/id").asText();
    }

    @Test
    void dispatchesApprovalCardsToImBindingAndFollowUpDecisionMessage() throws Exception {
        RegisteredUser owner = registerUser("bc_im");
        String tenantId = createTenant(owner);

        var binding = imGatewayService.createBinding(
                owner.accountId(),
                new ImGatewayApplicationService.CreateBindingCommand(
                        "feishu",
                        "oc_approval_chat_" + UUID.randomUUID().toString().substring(0, 6),
                        null,
                        "bot_approver",
                        null,
                        true
                )
        );

        var triggerRes = mockMvc.perform(post("/api/v1/enterprise/pipelines/pr-auto-review/trigger")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "eventSource": "github_pr",
                                  "summary": "Review PR #99 auth hardening",
                                  "requestedBy": "ci-bot",
                                  "channel": "feishu"
                                }
                                """))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode triggerJson = objectMapper.readTree(triggerRes.getResponse().getContentAsString());
        String approvalId = triggerJson.at("/data/approvalId").asText();
        String outputPreview = triggerJson.at("/data/outputPreview").asText();
        assertThat(approvalId).isNotBlank();
        assertThat(outputPreview).contains("[im:");

        var messagesAfterTrigger = imGatewayService.listMessages(owner.accountId(), binding.id());
        assertThat(messagesAfterTrigger).hasSize(1);
        assertThat(messagesAfterTrigger.get(0).contentText()).contains("MateOne Approval Required");
        assertThat(messagesAfterTrigger.get(0).contentText()).contains(approvalId);

        mockMvc.perform(post("/api/v1/enterprise/approvals/" + approvalId + "/decide")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "decision": "approve",
                                  "decidedBy": "owner",
                                  "note": "Looks good"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"));

        var messagesAfterDecision = imGatewayService.listMessages(owner.accountId(), binding.id());
        assertThat(messagesAfterDecision).hasSize(2);
        assertThat(messagesAfterDecision.get(1).contentText()).contains("APPROVED");
    }

    @Test
    void aggregatesServerSideRoiTelemetryAcrossMultipleSeatsAndDepartments() throws Exception {
        RegisteredUser owner = registerUser("bc_roi_a");
        RegisteredUser engineer = registerUser("bc_roi_b");
        String tenantId = createTenant(owner);
        String periodYm = DateTimeFormatter.ofPattern("yyyy-MM").withZone(ZoneOffset.UTC).format(Instant.now());

        mockMvc.perform(post("/api/v1/tenants/" + tenantId + "/members")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "accountId": "%s",
                                  "role": "MEMBER"
                                }
                                """.formatted(engineer.accountId())))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/enterprise/roi/telemetry")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "department": "Engineering",
                                  "periodYm": "%s",
                                  "actualUsd": 12.0,
                                  "baselineUsd": 40.0,
                                  "savedUsd": 28.0,
                                  "cacheHitRatePct": 50.0,
                                  "dlpHits": 5,
                                  "dlpBlocked": 1,
                                  "aiAcceptedSuggestions": 8,
                                  "aiTotalSuggestions": 10
                                }
                                """.formatted(periodYm)))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/enterprise/roi/telemetry")
                        .header("Authorization", "Bearer " + engineer.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "department": "SRE",
                                  "periodYm": "%s",
                                  "actualUsd": 8.0,
                                  "baselineUsd": 20.0,
                                  "savedUsd": 12.0,
                                  "cacheHitRatePct": 30.0,
                                  "dlpHits": 3,
                                  "dlpBlocked": 2,
                                  "aiAcceptedSuggestions": 6,
                                  "aiTotalSuggestions": 10
                                }
                                """.formatted(periodYm)))
                .andExpect(status().isOk());

        assertThat(enterpriseStateRepository.findRoiTelemetry(tenantId, periodYm)).hasSize(2);
        assertThat(enterpriseStateRepository.findRoiTelemetry("other-tenant-roi", periodYm)).isEmpty();

        mockMvc.perform(get("/api/v1/enterprise/roi/summary")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.actualSpendUsd").value(20.0))
                .andExpect(jsonPath("$.data.baselineSpendUsd").value(60.0))
                .andExpect(jsonPath("$.data.totalSavedUsd").value(40.0))
                .andExpect(jsonPath("$.data.cacheHitRatePct").value(40.0))
                .andExpect(jsonPath("$.data.dlpProtectedEvents").value(8))
                .andExpect(jsonPath("$.data.dlpBlockedEvents").value(3))
                .andExpect(jsonPath("$.data.aiCodeAcceptanceRatePct").value(70.0))
                .andExpect(jsonPath("$.data.departments.length()").value(2));
    }

    @Test
    void executesRealCloudSandboxOffloadAndBroadcastsSseEvents() throws Exception {
        RegisteredUser owner = registerUser("bc_exec");
        String tenantId = createTenant(owner);

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/exec", exchange -> {
            byte[] resp = "{\"stdout\":\"build ok\"}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, resp.length);
            try (var os = exchange.getResponseBody()) {
                os.write(resp);
            }
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            var ccRes = mockMvc.perform(post("/api/v1/cloud-computers")
                            .header("Authorization", "Bearer " + owner.accessToken())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "name": "Local Mock Sandbox",
                                      "region": "local",
                                      "spec": "4c-8g",
                                      "endpointUrl": "http://127.0.0.1:%d"
                                    }
                                    """.formatted(port)))
                    .andExpect(status().isOk())
                    .andReturn();
            String computerId = objectMapper.readTree(ccRes.getResponse().getContentAsString())
                    .at("/data/id").asText();

            var jobRes = mockMvc.perform(post("/api/v1/enterprise/offload/jobs")
                            .header("Authorization", "Bearer " + owner.accessToken())
                            .header("X-Tenant-Id", tenantId)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "title": "Run sandbox build",
                                      "targetType": "cloud_sandbox",
                                      "targetId": "%s",
                                      "targetLabel": "Local Mock Sandbox",
                                      "commandOrPrompt": "echo build ok"
                                    }
                                    """.formatted(computerId)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.status").value("running"))
                    .andReturn();
            String jobId = objectMapper.readTree(jobRes.getResponse().getContentAsString())
                    .at("/data/id").asText();

            String finalStatus = "running";
            String stdoutPreview = "";
            for (int i = 0; i < 40; i++) {
                var stored = enterpriseStateRepository.findOffloadJobs(tenantId).stream()
                        .filter(j -> j.id().equals(jobId))
                        .findFirst();
                if (stored.isPresent() && !"running".equals(stored.get().status())) {
                    finalStatus = stored.get().status();
                    stdoutPreview = stored.get().stdoutPreview();
                    break;
                }
                Thread.sleep(50);
            }
            assertThat(finalStatus).isEqualTo("completed");
            assertThat(stdoutPreview).contains("build ok");

            // Also update governance policy and verify both events appear in /api/v1/events/recent.
            mockMvc.perform(put("/api/v1/enterprise/governance-policy")
                            .header("Authorization", "Bearer " + owner.accessToken())
                            .header("X-Tenant-Id", tenantId)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "organizationName": "BatchC Governance",
                                      "autopilot": { "enabled": true, "mode": "balanced", "monthlyBudgetUsd": 500, "budgetWarningPct": 80, "budgetHardAction": "downgrade", "preferLocalForSimple": true, "privacyPinLocal": true, "semanticCacheEnabled": true, "baselineModel": "claude-sonnet-5-5" },
                                      "dlp": { "enabled": true, "action": "redact", "reversibleRedaction": true, "strictLocalOnly": false, "exemptLocalUpstreams": true, "detectApiKeys": true, "detectPrivateKeys": true, "detectCredentialsAndJwts": true, "detectPrivateIps": true, "detectPii": true, "customTerms": [] }
                                    }
                                    """))
                    .andExpect(status().isOk());

            var eventsRes = mockMvc.perform(get("/api/v1/events/recent?limit=20")
                            .header("Authorization", "Bearer " + owner.accessToken()))
                    .andExpect(status().isOk())
                    .andReturn();
            String eventsBody = eventsRes.getResponse().getContentAsString();
            assertThat(eventsBody).contains("enterprise.offload.updated");
            assertThat(eventsBody).contains("enterprise.governance.updated");
        } finally {
            server.stop(0);
        }
    }
}
