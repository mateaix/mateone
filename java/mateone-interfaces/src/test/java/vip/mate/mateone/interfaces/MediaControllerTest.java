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

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MediaControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String issueLocalToken() throws Exception {
        var res = mockMvc.perform(post("/api/v1/auth/local-skip")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"deviceName\":\"MediaMac\",\"platform\":\"macos\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.at("/data/accessToken").asText();
    }

    @Test
    void mediaBlobsAndGenerationInvocationLifecycle() throws Exception {
        String token = issueLocalToken();
        String b64 = Base64.getEncoder().encodeToString("hello-media".getBytes(StandardCharsets.UTF_8));

        // Reject forbidden executable MIME type
        mockMvc.perform(post("/api/v1/media/blobs")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mimeType\":\"application/x-msdownload\",\"base64Data\":\"" + b64 + "\"}"))
                .andExpect(status().isBadRequest());

        var blobRes = mockMvc.perform(post("/api/v1/media/blobs")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mimeType\":\"image/png\",\"base64Data\":\"" + b64 + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mimeType").value("image/png"))
                .andExpect(jsonPath("$.data.byteSize").value(11))
                .andReturn();
        String blobId = objectMapper.readTree(blobRes.getResponse().getContentAsString())
                .at("/data/id").asText();

        mockMvc.perform(post("/api/v1/media/invocations")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "mediaKind": "image",
                                  "model": "nano-banana-pro",
                                  "prompt": "Minimalist isometric agent switchboard"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mediaKind").value("image"))
                .andExpect(jsonPath("$.data.blob.mimeType").value("image/png"));

        mockMvc.perform(get("/api/v1/media/blobs")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2));

        mockMvc.perform(delete("/api/v1/media/blobs/" + blobId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/media/blobs/" + blobId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }
}
