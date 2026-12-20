package vip.mate.mateone.infrastructure.ai;

import org.junit.jupiter.api.Test;
import vip.mate.mateone.application.port.LlmBridgePort.ChatMessage;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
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

        // OpenAI Responses protocol
        List<Map<String, Object>> responses = RustLlmBridgeAdapter.toRoleMessages(messages, "openai-responses");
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
}
