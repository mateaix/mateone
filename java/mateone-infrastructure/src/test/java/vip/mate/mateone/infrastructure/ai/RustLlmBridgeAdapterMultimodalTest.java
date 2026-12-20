package vip.mate.mateone.infrastructure.ai;

import org.junit.jupiter.api.Test;
import vip.mate.mateone.application.port.LlmBridgePort.ChatMessage;
import vip.mate.mateone.application.port.LlmBridgePort.DiscoveredLocalModel;
import vip.mate.mateone.application.session.SessionApplicationService;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RustLlmBridgeAdapterMultimodalTest {

    private static final String SAMPLE_PROMPT =
            "<attached-image name=\"shot.png\" mime=\"image/png\" data-url=\"data:image/png;base64,iVBORw0KGgo=\">[attached image: shot.png]</attached-image>\n\nDescribe this screenshot";

    @Test
    void formatsLatestUserImageAsMultimodalPartsForAllProtocolsAndStripsHistory() {
        List<ChatMessage> messages = List.of(
                new ChatMessage("user", SAMPLE_PROMPT),
                new ChatMessage("assistant", "Previous reply"),
                new ChatMessage("user", SAMPLE_PROMPT)
        );

        // OpenAI Chat protocol
        List<Map<String, Object>> openaiChat = RustLlmBridgeAdapter.toRoleMessages(messages, "openai-chat");
        assertEquals(3, openaiChat.size());
        String priorUser = assertInstanceOf(String.class, openaiChat.get(0).get("content"));
        assertFalse(priorUser.contains("iVBORw0KGgo="));
        assertTrue(priorUser.contains("[attached image: shot.png]"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> latestChatParts = (List<Map<String, Object>>) openaiChat.get(2).get("content");
        assertEquals(2, latestChatParts.size());
        assertEquals("text", latestChatParts.get(0).get("type"));
        assertEquals("Describe this screenshot", latestChatParts.get(0).get("text"));
        assertEquals("image_url", latestChatParts.get(1).get("type"));

        // Anthropic protocol
        List<Map<String, Object>> anthropic = RustLlmBridgeAdapter.toRoleMessages(messages, "anthropic");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> latestAnthParts = (List<Map<String, Object>>) anthropic.get(2).get("content");
        assertEquals(2, latestAnthParts.size());
        assertEquals("image", latestAnthParts.get(0).get("type"));
        @SuppressWarnings("unchecked")
        Map<String, Object> source = (Map<String, Object>) latestAnthParts.get(0).get("source");
        assertEquals("base64", source.get("type"));
        assertEquals("image/png", source.get("media_type"));
        assertEquals("iVBORw0KGgo=", source.get("data"));
        assertEquals("text", latestAnthParts.get(1).get("type"));

        // OpenAI Responses protocol — every item must be type:"message" with input_text/output_text/input_image
        List<Map<String, Object>> responses = RustLlmBridgeAdapter.toRoleMessages(messages, "openai-responses");
        assertEquals(3, responses.size());
        assertEquals("message", responses.get(0).get("type"));
        assertEquals("user", responses.get(0).get("role"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> priorRespUserParts = (List<Map<String, Object>>) responses.get(0).get("content");
        assertEquals("input_text", priorRespUserParts.get(0).get("type"));
        assertFalse(String.valueOf(priorRespUserParts.get(0).get("text")).contains("iVBORw0KGgo="));
        assertTrue(String.valueOf(priorRespUserParts.get(0).get("text")).contains("[attached image: shot.png]"));

        assertEquals("message", responses.get(1).get("type"));
        assertEquals("assistant", responses.get(1).get("role"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> priorRespAsstParts = (List<Map<String, Object>>) responses.get(1).get("content");
        assertEquals("output_text", priorRespAsstParts.get(0).get("type"));
        assertEquals("Previous reply", priorRespAsstParts.get(0).get("text"));

        assertEquals("message", responses.get(2).get("type"));
        assertEquals("user", responses.get(2).get("role"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> latestRespParts = (List<Map<String, Object>>) responses.get(2).get("content");
        assertEquals(2, latestRespParts.size());
        assertEquals("input_text", latestRespParts.get(0).get("type"));
        assertEquals("input_image", latestRespParts.get(1).get("type"));
        assertEquals("data:image/png;base64,iVBORw0KGgo=", latestRespParts.get(1).get("image_url"));
    }

    @Test
    void stripAttachedImageDataUrlsRemovesBase64Payload() {
        String stripped = RustLlmBridgeAdapter.stripAttachedImageDataUrls(SAMPLE_PROMPT);
        assertFalse(stripped.contains("<attached-image"));
        assertFalse(stripped.contains("iVBORw0KGgo="));
        assertTrue(stripped.contains("[attached image: shot.png]"));
        assertTrue(stripped.contains("Describe this screenshot"));
    }

    @Test
    void routesDiscoveredMagpieModelInsteadOfOllama() {
        DiscoveredLocalModel magpieModel = new DiscoveredLocalModel(
                "codex/gpt-6.3-astra", "GPT-6.3 Astra", "magpie", "http://127.0.0.1:3425",
                null, null, "codex", "GPT-6.3 Astra · ChatGPT", 272000,
                "GPT-6.3 Astra", "ChatGPT", true, 128000, true, true, true,
                List.of("low", "medium", "high"), "openai-responses", 8.0, 40.0, 0.4, 10.0
        );
        DiscoveredLocalModel ollamaModel = new DiscoveredLocalModel(
                "gemma4:latest", "Gemma 4", "ollama", "http://127.0.0.1:11434",
                null, null, "ollama", null, 131072,
                "Gemma 4", null, false, 8192, true, true, true,
                List.of(), "openai-chat", 0.0, 0.0, 0.0, 0.0
        );
        List<DiscoveredLocalModel> models = List.of(ollamaModel, magpieModel);

        assertTrue(SessionApplicationService.isLocalOrDiscoveredProvider("local-auto"));
        assertTrue(SessionApplicationService.isLocalOrDiscoveredProvider("magpie"));
        assertTrue(SessionApplicationService.isLocalOrDiscoveredProvider("ollama"));

        DiscoveredLocalModel pickedByModel = SessionApplicationService.selectDiscoveredLocalModel(
                models, "local-auto", "codex/gpt-6.3-astra"
        );
        assertNotNull(pickedByModel);
        assertEquals("magpie", pickedByModel.runtime());
        assertEquals("http://127.0.0.1:3425", pickedByModel.baseUrl());
        assertEquals("openai-responses", pickedByModel.nativeProtocol());

        DiscoveredLocalModel pickedByRuntime = SessionApplicationService.selectDiscoveredLocalModel(
                models, "magpie", null
        );
        assertNotNull(pickedByRuntime);
        assertEquals("codex/gpt-6.3-astra", pickedByRuntime.id());
    }
}
