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
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository;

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
class EnterpriseSecurityAndPersistenceTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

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

    @Test
    void enforcesTenantIsolationRbacAndPersistsEnterpriseStateToDb() throws Exception {
        RegisteredUser owner = registerUser("ent_owner");
        RegisteredUser outsider = registerUser("ent_user");

        // Owner creates tenant T1 (automatically assigned OWNER role).
        String slug = "corp-" + UUID.randomUUID().toString().substring(0, 8);
        var tenantRes = mockMvc.perform(post("/api/v1/tenants")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Acme Corp",
                                  "slug": "%s",
                                  "plan": "enterprise"
                                }
                                """.formatted(slug)))
                .andExpect(status().isOk())
                .andReturn();
        String tenantId = objectMapper.readTree(tenantRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // Non-member is blocked from T1 governance, ROI, and audit endpoints.
        mockMvc.perform(get("/api/v1/enterprise/governance-policy")
                        .header("Authorization", "Bearer " + outsider.accessToken())
                        .header("X-Tenant-Id", tenantId))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/enterprise/roi/summary")
                        .header("Authorization", "Bearer " + outsider.accessToken())
                        .header("X-Tenant-Id", tenantId))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/audit/logs?tenantId=" + tenantId)
                        .header("Authorization", "Bearer " + outsider.accessToken()))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/audit/verify?tenantId=" + tenantId)
                        .header("Authorization", "Bearer " + outsider.accessToken()))
                .andExpect(status().isForbidden());

        // Add outsider as VIEWER of T1.
        mockMvc.perform(post("/api/v1/tenants/" + tenantId + "/members")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "accountId": "%s",
                                  "role": "VIEWER"
                                }
                                """.formatted(outsider.accountId())))
                .andExpect(status().isOk());

        // VIEWER can read governance & ROI, but cannot mutate policy, reset history, append or read audit logs.
        mockMvc.perform(get("/api/v1/enterprise/governance-policy")
                        .header("Authorization", "Bearer " + outsider.accessToken())
                        .header("X-Tenant-Id", tenantId))
                .andExpect(status().isOk());

        mockMvc.perform(put("/api/v1/enterprise/governance-policy")
                        .header("Authorization", "Bearer " + outsider.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "organizationName": "Tampered Corp",
                                  "autopilot": { "enabled": true, "mode": "balanced", "monthlyBudgetUsd": 500, "budgetWarningPct": 80, "budgetHardAction": "warn_only", "preferLocalForSimple": true, "privacyPinLocal": true, "semanticCacheEnabled": true, "baselineModel": "claude-opus-4" },
                                  "dlp": { "enabled": true, "action": "redact", "reversibleRedaction": true, "strictLocalOnly": false, "exemptLocalUpstreams": true, "detectApiKeys": true, "detectPrivateKeys": true, "detectCredentialsAndJwts": true, "detectPrivateIps": true, "detectPii": true, "customTerms": [] }
                                }
                                """))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/enterprise/pipelines/reset-history")
                        .header("Authorization", "Bearer " + outsider.accessToken())
                        .header("X-Tenant-Id", tenantId))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/audit/logs?tenantId=" + tenantId)
                        .header("Authorization", "Bearer " + outsider.accessToken()))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/audit/logs")
                        .header("Authorization", "Bearer " + outsider.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "tenantId": "%s",
                                  "action": "viewer.probe",
                                  "resourceType": "policy",
                                  "resourceId": "p1",
                                  "outcome": "denied"
                                }
                                """.formatted(tenantId)))
                .andExpect(status().isForbidden());

        // OWNER updates governance policy, publishes shared memory, triggers pipeline, creates approval, dispatches offload.
        mockMvc.perform(put("/api/v1/enterprise/governance-policy")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "organizationName": "Acme Corp Enterprise",
                                  "autopilot": { "enabled": true, "mode": "privacy_first", "monthlyBudgetUsd": 1200, "budgetWarningPct": 75, "budgetHardAction": "downgrade", "preferLocalForSimple": true, "privacyPinLocal": true, "semanticCacheEnabled": true, "baselineModel": "claude-opus-4" },
                                  "dlp": { "enabled": true, "action": "block", "reversibleRedaction": true, "strictLocalOnly": true, "exemptLocalUpstreams": true, "detectApiKeys": true, "detectPrivateKeys": true, "detectCredentialsAndJwts": true, "detectPrivateIps": true, "detectPii": true, "customTerms": ["ACME-SECRET"] }
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.organizationName").value("Acme Corp Enterprise"));

        mockMvc.perform(post("/api/v1/enterprise/shared-memories")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "category": "security",
                                  "title": "Tenant T1 DLP Rule",
                                  "content": "Always mask customer identifiers before cloud routing.",
                                  "tags": ["dlp", "t1"],
                                  "importance": 9,
                                  "pinned": true,
                                  "authorName": "Owner"
                                }
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/enterprise/pipelines/pr-auto-review/trigger")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "eventSource": "github_pr",
                                  "summary": "Review PR #42 for tenant T1",
                                  "requestedBy": "ci-bot",
                                  "channel": "feishu"
                                }
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/enterprise/offload/jobs")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Nightly build T1",
                                  "targetType": "cloud_sandbox",
                                  "targetId": "sbx-1",
                                  "targetLabel": "Cloud Sandbox 1",
                                  "commandOrPrompt": "mvn -q test"
                                }
                                """))
                .andExpect(status().isOk());

        // Verify ROI summary is scoped strictly to T1 (not org-default).
        mockMvc.perform(get("/api/v1/enterprise/roi/summary")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .header("X-Tenant-Id", tenantId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.organizationName").value("Acme Corp Enterprise"))
                .andExpect(jsonPath("$.data.sharedOrgMemoriesCount").value(1))
                .andExpect(jsonPath("$.data.autonomousPipelineRuns").value(1))
                .andExpect(jsonPath("$.data.offloadedComputeJobs").value(1));

        // Verify Flyway V6 database persistence directly through repository port.
        var persistedPolicy = enterpriseStateRepository.findPolicy(tenantId);
        assertThat(persistedPolicy).isPresent();
        assertThat(persistedPolicy.get().organizationName()).isEqualTo("Acme Corp Enterprise");
        assertThat(enterpriseStateRepository.findSharedMemories(tenantId)).hasSize(1);
        assertThat(enterpriseStateRepository.findPipelineRuns(tenantId)).hasSize(1);
        assertThat(enterpriseStateRepository.findApprovalCards(tenantId)).hasSize(1);
        assertThat(enterpriseStateRepository.findOffloadJobs(tenantId)).hasSize(1);

        // Confirm strict cross-tenant isolation in Flyway V6 storage.
        String otherTenantId = "other-tenant-" + UUID.randomUUID().toString().substring(0, 8);
        assertThat(enterpriseStateRepository.findPolicy(otherTenantId)).isEmpty();
        assertThat(enterpriseStateRepository.findSharedMemories(otherTenantId)).isEmpty();
        assertThat(enterpriseStateRepository.findPipelineRuns(otherTenantId)).isEmpty();
        assertThat(enterpriseStateRepository.findApprovalCards(otherTenantId)).isEmpty();
        assertThat(enterpriseStateRepository.findOffloadJobs(otherTenantId)).isEmpty();
    }
}
