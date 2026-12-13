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

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class I18nAndAppearanceControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void i18nUsesEnglishAsPrimaryAndNegotiatesAcceptLanguage() throws Exception {
        mockMvc.perform(get("/api/v1/i18n/locales"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].code").value("en"))
                .andExpect(jsonPath("$.data[0].primary").value(true))
                .andExpect(jsonPath("$.data[*].code", hasItem("ko")))
                .andExpect(jsonPath("$.data[*].displayName", hasItem("한국어")));

        mockMvc.perform(get("/api/v1/i18n/messages"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Language", "en"))
                .andExpect(jsonPath("$.data.locale").value("en"))
                .andExpect(jsonPath("$.data.messages['theme.dark_mode']").value("Dark Mode"));

        mockMvc.perform(get("/api/v1/i18n/messages").header("Accept-Language", "zh-CN,en;q=0.8"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Language", "zh-CN"))
                .andExpect(jsonPath("$.data.messages['theme.dark_mode']").value("暗黑模式"));

        mockMvc.perform(get("/api/v1/i18n/messages").header("Accept-Language", "ko-KR,en;q=0.8"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Language", "ko"))
                .andExpect(jsonPath("$.data.messages['theme.dark_mode']").value("다크 모드"));
    }

    @Test
    void appearanceSupportsDarkOledLightAndCssVariables() throws Exception {
        mockMvc.perform(get("/api/v1/appearance/themes"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value("mateone-dark"));

        mockMvc.perform(get("/api/v1/appearance/themes/mateone-midnight-oled/css?mode=dark"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("--mo-bg-canvas: #000000;")));

        var loginRes = mockMvc.perform(post("/api/v1/auth/local-skip"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode root = objectMapper.readTree(loginRes.getResponse().getContentAsString());
        String token = root.at("/data/accessToken").asText();

        mockMvc.perform(put("/api/v1/appearance/preferences")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"locale\":\"ja\",\"themeMode\":\"dark\",\"themeId\":\"mateone-midnight-oled\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.locale").value("ja"))
                .andExpect(jsonPath("$.data.resolvedTheme.id").value("mateone-midnight-oled"))
                .andExpect(jsonPath("$.data.resolvedTheme.appearance").value("dark"));

        mockMvc.perform(put("/api/v1/appearance/preferences")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"locale\":\"ko\",\"themeMode\":\"dark\",\"themeId\":\"mateone-dark\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.locale").value("ko"));
    }
}
