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

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class DeviceControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"DevSeedMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void deviceRegistrationHeartbeatPairingAndIndependentPermissionsFlow() throws Exception {
        String token = issueLocalToken();

        // 1. Register host device with remoteControl=true, remoteDesktop=false
        var regRes = mockMvc.perform(post("/api/v1/devices")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "deviceName": "Studio Mac",
                                  "platform": "macos",
                                  "remoteControlEnabled": true,
                                  "remoteDesktopEnabled": false
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.remoteControlEnabled").value(true))
                .andExpect(jsonPath("$.data.remoteDesktopEnabled").value(false))
                .andReturn();
        String devId = objectMapper.readTree(regRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        // 2. Heartbeat updates busy status
        mockMvc.perform(post("/api/v1/devices/" + devId + "/heartbeat")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"busy\":true,\"online\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.busy").value(true));

        // 3. Toggle remoteDesktopEnabled independently without mutating remoteControlEnabled
        mockMvc.perform(put("/api/v1/devices/" + devId + "/permissions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"remoteDesktopEnabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.remoteControlEnabled").value(true))
                .andExpect(jsonPath("$.data.remoteDesktopEnabled").value(true));

        // 4. Issue and claim pairing token
        var pairRes = mockMvc.perform(post("/api/v1/devices/" + devId + "/pairing-token")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pairingToken").isNotEmpty())
                .andReturn();
        String pairingToken = objectMapper.readTree(pairRes.getResponse().getContentAsString())
                .at("/data/pairingToken").asText();

        mockMvc.perform(post("/api/v1/devices/pair")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pairingToken\":\"" + pairingToken + "\",\"deviceName\":\"MatePhone\",\"platform\":\"ios\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deviceName").value("MatePhone"));

        // 5. List & revoke
        mockMvc.perform(get("/api/v1/devices")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + devId + "')]").exists())
                .andExpect(jsonPath("$.data[?(@.deviceName=='MatePhone')]").exists());

        mockMvc.perform(delete("/api/v1/devices/" + devId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/devices")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id=='" + devId + "')]").doesNotExist());
    }

    @Test
    void sshHostVaultEncryptionMaskingAndTestFlow() throws Exception {
        String token = issueLocalToken();

        var sshRes = mockMvc.perform(post("/api/v1/ssh-hosts")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "alias": "prod-gpu",
                                  "hostname": "127.0.0.1",
                                  "port": 65432,
                                  "username": "ubuntu",
                                  "authMethod": "key",
                                  "credentials": "demo-ssh-passphrase-secret-999"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.alias").value("prod-gpu"))
                .andExpect(jsonPath("$.data.credentialsMasked").value(org.hamcrest.Matchers.not("demo-ssh-passphrase-secret-999")))
                .andReturn();
        String hostId = objectMapper.readTree(sshRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/ssh-hosts/" + hostId + "/test")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(hostId))
                .andExpect(jsonPath("$.data.reachable").value(false));

        mockMvc.perform(delete("/api/v1/ssh-hosts/" + hostId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void cloudComputerProvisionStartStopLifecycleFlow() throws Exception {
        String token = issueLocalToken();

        var ccRes = mockMvc.perform(post("/api/v1/cloud-computers")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Dev Sandbox EU\",\"region\":\"eu\",\"spec\":\"16c-64g\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("stopped"))
                .andReturn();
        String ccId = objectMapper.readTree(ccRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/cloud-computers/" + ccId + "/start")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("running"));

        mockMvc.perform(post("/api/v1/cloud-computers/" + ccId + "/stop")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("stopped"));

        mockMvc.perform(delete("/api/v1/cloud-computers/" + ccId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void deviceSyncKeyRotationAndListingFlow() throws Exception {
        String token = issueLocalToken();

        var regRes = mockMvc.perform(post("/api/v1/devices")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"KeySyncMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String devId = objectMapper.readTree(regRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/devices/" + devId + "/sync-key")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"publicKeyBase64\":\"x25519-pub-v1-abc\",\"algorithm\":\"X25519\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.keyVersion").value(1))
                .andExpect(jsonPath("$.data.fingerprint").value(org.hamcrest.Matchers.startsWith("sha256:")));

        mockMvc.perform(post("/api/v1/devices/" + devId + "/sync-key")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"publicKeyBase64\":\"x25519-pub-v2-xyz\",\"algorithm\":\"X25519\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.keyVersion").value(2));

        mockMvc.perform(get("/api/v1/devices/sync-keys")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.deviceId=='" + devId + "' && @.keyVersion==2)]").exists());
    }

    @Test
    void deviceFleetStatusUpdateAndDisconnectFlow() throws Exception {
        String token = issueLocalToken();

        var regRes = mockMvc.perform(post("/api/v1/devices")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"FleetNode\",\"platform\":\"linux\",\"remoteControlEnabled\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String devId = objectMapper.readTree(regRes.getResponse().getContentAsString()).at("/data/id").asText();

        mockMvc.perform(post("/api/v1/devices/" + devId + "/heartbeat")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"busy\":true,\"online\":true}"))
                .andExpect(status().isOk());

        mockMvc.perform(patch("/api/v1/devices/" + devId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"FleetNode-Renamed\",\"appVersion\":\"0.3.4-SNAPSHOT\",\"remoteDesktopEnabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deviceName").value("FleetNode-Renamed"))
                .andExpect(jsonPath("$.data.remoteControlEnabled").value(true))
                .andExpect(jsonPath("$.data.remoteDesktopEnabled").value(true));

        mockMvc.perform(get("/api/v1/devices/status")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCount").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.data.onlineCount").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.data.busyCount").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.data.devices[?(@.id=='" + devId + "' && @.deviceName=='FleetNode-Renamed' && @.effectiveOnline==true)]").exists());

        mockMvc.perform(post("/api/v1/devices/" + devId + "/disconnect")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.online").value(false))
                .andExpect(jsonPath("$.data.busy").value(false));
    }
}
