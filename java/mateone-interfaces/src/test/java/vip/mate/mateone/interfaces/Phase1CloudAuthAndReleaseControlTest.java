package vip.mate.mateone.interfaces;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.infrastructure.config.MateOneProperties;
import vip.mate.mateone.interfaces.web.RateLimitFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class Phase1CloudAuthAndReleaseControlTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AccountRepository accountRepository;

    private record AuthSession(String accountId, String accessToken, String refreshToken) {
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
        return new AuthSession(
                accountId,
                json.at("/data/accessToken").asText(),
                json.at("/data/refreshToken").asText()
        );
    }

    @Test
    void authProvidersDiscoveryAndAdminSsoCrud() throws Exception {
        AuthSession admin = register("sso_admin", true);
        AuthSession user = register("sso_user", false);

        mockMvc.perform(get("/api/v1/auth/providers"))
                .andExpect(status().isOk())
                .andExpect(header().exists("X-Request-Id"))
                .andExpect(jsonPath("$.data.region").value("cn"))
                .andExpect(jsonPath("$.data.ssoEnabled").value(true));

        // Non-admin forbidden
        mockMvc.perform(post("/api/v1/auth/sso/connections")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"orgSlug":"acme","emailDomain":"acme.example","displayName":"Acme SSO"}
                                """))
                .andExpect(status().isForbidden());

        String slug = "acme-" + UUID.randomUUID().toString().substring(0, 6);
        String domain = slug + ".example";
        var created = mockMvc.perform(post("/api/v1/auth/sso/connections")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "tenantId": "org-default",
                                  "orgSlug": "%s",
                                  "emailDomain": "%s",
                                  "providerType": "oidc",
                                  "displayName": "Acme Corp SSO",
                                  "issuerUrl": "https://idp.acme.example"
                                }
                                """.formatted(slug, domain)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.orgSlug").value(slug))
                .andReturn();
        String ssoId = objectMapper.readTree(created.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/auth/discovery")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email": "alice@%s"}
                                """.formatted(domain)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.ssoConnections[0].orgSlug").value(slug));

        mockMvc.perform(post("/api/v1/auth/sso/discovery")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"org": "%s"}
                                """.formatted(slug)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.connections[0].issuerUrl").value("https://idp.acme.example"));

        mockMvc.perform(delete("/api/v1/auth/sso/connections/" + ssoId)
                        .header("Authorization", "Bearer " + admin.accessToken()))
                .andExpect(status().isOk());
    }

    @Test
    void emailOtpLoginCooldownMismatchAndSingleUseReplay() throws Exception {
        String email = "otp_" + UUID.randomUUID().toString().substring(0, 8) + "@mate.vip";
        var reqRes = mockMvc.perform(post("/api/v1/auth/otp/request")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"channel": "email", "email": "%s"}
                                """.formatted(email)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("sent"))
                .andReturn();
        String devCode = objectMapper.readTree(reqRes.getResponse().getContentAsString()).at("/data/devCode").asText();
        assertThat(devCode).matches("\\d{6}");

        // Immediate retry blocked by cooldown
        mockMvc.perform(post("/api/v1/auth/otp/request")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"channel": "email", "email": "%s"}
                                """.formatted(email)))
                .andExpect(status().isTooManyRequests());

        // Wrong code rejected
        mockMvc.perform(post("/api/v1/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"channel": "email", "email": "%s", "code": "000000"}
                                """.formatted(email)))
                .andExpect(status().isUnauthorized());

        // Valid code logs in and issues tokens
        mockMvc.perform(post("/api/v1/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"channel": "email", "email": "%s", "code": "%s", "displayName": "OTP User"}
                                """.formatted(email, devCode)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.data.profile.email").value(email));

        // Replay rejected (single-use)
        mockMvc.perform(post("/api/v1/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"channel": "email", "email": "%s", "code": "%s"}
                                """.formatted(email, devCode)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void qrHandoffCompleteLifecycleApproveDenyAndNoReplay() throws Exception {
        AuthSession approver = register("qr_owner", false);

        var createRes = mockMvc.perform(post("/api/v1/auth/qr/handoffs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andReturn();
        JsonNode created = objectMapper.readTree(createRes.getResponse().getContentAsString()).path("data");
        String handoffId = created.path("handoffId").asText();
        String scanToken = created.path("scanToken").asText();
        String pollSecret = created.path("pollSecret").asText();

        // /state requires JWT
        mockMvc.perform(get("/api/v1/auth/qr/handoffs/" + handoffId + "/state"))
                .andExpect(status().isUnauthorized());

        // Claim (public)
        mockMvc.perform(post("/api/v1/auth/qr/handoffs/" + handoffId + "/claim")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"scanToken": "%s", "deviceId": "dev-mac-1", "deviceName": "MacBook Pro", "platform": "macos"}
                                """.formatted(scanToken)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("claimed"));

        // State visible with JWT
        mockMvc.perform(get("/api/v1/auth/qr/handoffs/" + handoffId + "/state")
                        .header("Authorization", "Bearer " + approver.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("claimed"))
                .andExpect(jsonPath("$.data.claimerDeviceName").value("MacBook Pro"));

        // Approve
        mockMvc.perform(post("/api/v1/auth/qr/handoffs/" + handoffId + "/decision")
                        .header("Authorization", "Bearer " + approver.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"approve": true}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"));

        // Poll exchanges once
        mockMvc.perform(post("/api/v1/auth/qr/handoffs/" + handoffId + "/poll")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pollSecret": "%s"}
                                """.formatted(pollSecret)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"))
                .andExpect(jsonPath("$.data.tokens.accessToken").isNotEmpty());

        // Second poll returns consumed without tokens
        mockMvc.perform(post("/api/v1/auth/qr/handoffs/" + handoffId + "/poll")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pollSecret": "%s"}
                                """.formatted(pollSecret)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("consumed"))
                .andExpect(jsonPath("$.data.tokens").doesNotExist());

        // Denied flow
        var createDeny = mockMvc.perform(post("/api/v1/auth/qr/handoffs"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode deniedCreated = objectMapper.readTree(createDeny.getResponse().getContentAsString()).path("data");
        String denyId = deniedCreated.path("handoffId").asText();
        String denyPoll = deniedCreated.path("pollSecret").asText();
        mockMvc.perform(post("/api/v1/auth/qr/handoffs/" + denyId + "/decision")
                        .header("Authorization", "Bearer " + approver.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"approve": false}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("denied"));
        mockMvc.perform(post("/api/v1/auth/qr/handoffs/" + denyId + "/poll")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pollSecret": "%s"}
                                """.formatted(denyPoll)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("denied"));
    }

    @Test
    void membershipExchangeScopesJwtAndBootstrapResolvesTenant() throws Exception {
        AuthSession owner = register("ws_owner", false);
        String slug = "team-" + UUID.randomUUID().toString().substring(0, 6);
        var tenantRes = mockMvc.perform(post("/api/v1/tenants")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"slug": "%s", "name": "Team Alpha"}
                                """.formatted(slug)))
                .andExpect(status().isOk())
                .andReturn();
        String tenantId = objectMapper.readTree(tenantRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(get("/api/v1/auth/memberships")
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.tenantId=='%s')].role".formatted(tenantId)).value("OWNER"));

        var exchangeRes = mockMvc.perform(post("/api/v1/auth/memberships/exchange")
                        .header("Authorization", "Bearer " + owner.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"tenantId": "%s"}
                                """.formatted(tenantId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.accessToken").isNotEmpty())
                .andReturn();
        String scopedToken = objectMapper.readTree(exchangeRes.getResponse().getContentAsString())
                .at("/data/accessToken").asText();

        mockMvc.perform(get("/api/v1/auth/memberships")
                        .header("Authorization", "Bearer " + scopedToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.tenantId=='%s')].active".formatted(tenantId)).value(true));

        // Tenant-targeted feature flag resolves automatically from scoped JWT without X-Tenant-Id
        AuthSession admin = register("ws_flag_admin", true);
        mockMvc.perform(put("/api/v1/admin/feature-flags/tenant_scoped_beta")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"enabled": true, "rolloutPercent": 100, "targetTenantIds": "%s"}
                                """.formatted(tenantId)))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/client/bootstrap")
                        .header("Authorization", "Bearer " + scopedToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cloud.region").value("cn"))
                .andExpect(jsonPath("$.data.cloud.featureFlags.tenant_scoped_beta").value(true));

        // Unscoped token (org-default) does NOT see the tenant-targeted flag
        mockMvc.perform(get("/api/v1/client/bootstrap")
                        .header("Authorization", "Bearer " + owner.accessToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cloud.featureFlags.tenant_scoped_beta").value(false));
    }

    @Test
    void featureFlagsBootstrapEtagInvalidationAndTauriUpdaterManifest() throws Exception {
        AuthSession admin = register("rel_admin", true);
        AuthSession user = register("rel_user", false);

        // Initial bootstrap
        var b1 = mockMvc.perform(get("/api/v1/client/bootstrap")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("X-Client-Version", "0.3.4"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cloud.relayEndpoints[0]").isNotEmpty())
                .andReturn();
        String etag1 = b1.getResponse().getHeader(HttpHeaders.ETAG);
        assertThat(etag1).isNotBlank();

        // Matching ETag -> 304
        mockMvc.perform(get("/api/v1/client/bootstrap")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("X-Client-Version", "0.3.4")
                        .header(HttpHeaders.IF_NONE_MATCH, etag1))
                .andExpect(status().isNotModified());

        // Non-admin cannot write feature flags
        mockMvc.perform(put("/api/v1/admin/feature-flags/new_canvas_ui")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"enabled": true, "rolloutPercent": 100}
                                """))
                .andExpect(status().isForbidden());

        // Admin enables feature flag -> bootstrap ETag changes and flag is active
        mockMvc.perform(put("/api/v1/admin/feature-flags/new_canvas_ui")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"enabled": true, "rolloutPercent": 100, "minClientVersion": "0.3.0", "description": "Canary UI"}
                                """))
                .andExpect(status().isOk());

        var b2 = mockMvc.perform(get("/api/v1/client/bootstrap")
                        .header("Authorization", "Bearer " + user.accessToken())
                        .header("X-Client-Version", "0.3.4")
                        .header(HttpHeaders.IF_NONE_MATCH, etag1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cloud.featureFlags.new_canvas_ui").value(true))
                .andReturn();
        assertThat(b2.getResponse().getHeader(HttpHeaders.ETAG)).isNotEqualTo(etag1);

        // Publish client release for darwin/aarch64
        String ver = "0.3.9";
        var relRes = mockMvc.perform(post("/api/v1/admin/releases")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "version": "%s",
                                  "channel": "stable",
                                  "targetOs": "darwin",
                                  "targetArch": "aarch64",
                                  "downloadUrl": "https://downloads.mate.vip/MateOne_%s_aarch64.app.tar.gz",
                                  "signature": "sig-test-tauri-v2",
                                  "releaseNotes": "Phase 1 cloud update test",
                                  "rolloutPercent": 100,
                                  "published": true
                                }
                                """.formatted(ver, ver)))
                .andExpect(status().isOk())
                .andReturn();
        String relId = objectMapper.readTree(relRes.getResponse().getContentAsString()).at("/data/id").asText();

        // Re-publishing same (channel, targetOs, targetArch, version) without id updates cleanly instead of 500
        mockMvc.perform(post("/api/v1/admin/releases")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "version": "%s",
                                  "channel": "stable",
                                  "targetOs": "darwin",
                                  "targetArch": "aarch64",
                                  "downloadUrl": "https://downloads.mate.vip/MateOne_%s_aarch64.app.tar.gz",
                                  "signature": "sig-test-tauri-v2-updated",
                                  "releaseNotes": "Updated release notes",
                                  "rolloutPercent": 100,
                                  "published": true
                                }
                                """.formatted(ver, ver)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(relId))
                .andExpect(jsonPath("$.data.releaseNotes").value("Updated release notes"));

        // Older client gets raw Tauri v2 JSON manifest (no ApiResponse wrapper)
        mockMvc.perform(get("/api/v1/updates/darwin/aarch64/0.3.3"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(ver))
                .andExpect(jsonPath("$.signature").value("sig-test-tauri-v2-updated"))
                .andExpect(jsonPath("$.pub_date").isNotEmpty())
                .andExpect(jsonPath("$.url").isNotEmpty());

        // Newer client gets 204 No Content
        mockMvc.perform(get("/api/v1/updates/darwin/aarch64/0.4.0"))
                .andExpect(status().isNoContent());

        // 0% rollout hidden from updater
        mockMvc.perform(post("/api/v1/admin/releases")
                        .header("Authorization", "Bearer " + admin.accessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "id": "%s",
                                  "version": "%s",
                                  "channel": "stable",
                                  "targetOs": "darwin",
                                  "targetArch": "aarch64",
                                  "downloadUrl": "https://downloads.mate.vip/MateOne_%s_aarch64.app.tar.gz",
                                  "signature": "sig-test-tauri-v2",
                                  "rolloutPercent": 0,
                                  "published": true
                                }
                                """.formatted(relId, ver, ver)))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/updates/darwin/aarch64/0.3.3"))
                .andExpect(status().isNoContent());

        mockMvc.perform(delete("/api/v1/admin/releases/" + relId)
                        .header("Authorization", "Bearer " + admin.accessToken()))
                .andExpect(status().isOk());
    }

    @Test
    void rateLimitReturns429WithRetryAfterAndRequestIdEchoed() throws Exception {
        mockMvc.perform(get("/api/v1/auth/providers")
                        .header("X-Request-Id", "req-phase1-check-001"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Request-Id", "req-phase1-check-001"));

        MateOneProperties props = new MateOneProperties();
        props.getSecurity().setAuthRateLimitCapacity(1.0);
        props.getSecurity().setAuthRateLimitRefillPerSecond(0.5);
        RateLimitFilter filter = new RateLimitFilter(props);
        FilterChain noop = (req, res) -> {};

        MockHttpServletRequest r1 = new MockHttpServletRequest("POST", "/api/v1/auth/otp/request");
        r1.setRemoteAddr("10.10.10.9");
        MockHttpServletResponse s1 = new MockHttpServletResponse();
        filter.doFilter(r1, s1, noop);
        assertThat(s1.getStatus()).isEqualTo(200);

        MockHttpServletRequest r2 = new MockHttpServletRequest("POST", "/api/v1/auth/otp/request");
        r2.setRemoteAddr("10.10.10.9");
        MockHttpServletResponse s2 = new MockHttpServletResponse();
        filter.doFilter(r2, s2, noop);
        assertThat(s2.getStatus()).isEqualTo(429);
        assertThat(s2.getHeader("Retry-After")).isEqualTo("2");
        assertThat(s2.getContentAsString()).contains("retryAfterSeconds");
    }
}
