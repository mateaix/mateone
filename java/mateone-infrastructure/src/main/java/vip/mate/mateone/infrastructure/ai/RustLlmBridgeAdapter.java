package vip.mate.mateone.infrastructure.ai;

import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;

@Component
public class RustLlmBridgeAdapter implements LlmBridgePort {

    private final RestClient restClient;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final String bridgeBaseUrl;

    public RustLlmBridgeAdapter(MateOneProperties properties, ObjectMapper objectMapper) {
        this.bridgeBaseUrl = properties.getRust().getBridgeUrl();
        this.objectMapper = objectMapper;
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Duration.ofMillis(800));
        rf.setReadTimeout(Duration.ofMillis(1500));
        this.restClient = RestClient.builder()
                .baseUrl(this.bridgeBaseUrl)
                .requestFactory(rf)
                .build();
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
    }

    @Override
    public boolean isHealthy() {
        try {
            String body = restClient.get().uri("/health").retrieve().body(String.class);
            return body != null && body.contains("ok");
        } catch (Exception ignored) {
            return false;
        }
    }

    @Override
    public List<ProviderDescriptor> listBuiltinProviders() {
        try {
            String raw = restClient.get().uri("/v1/catalog/providers").retrieve().body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode root = objectMapper.readTree(raw);
                JsonNode providers = root.get("providers");
                if (providers != null && providers.isArray() && !providers.isEmpty()) {
                    List<ProviderDescriptor> out = new ArrayList<>();
                    for (JsonNode p : providers) {
                        List<ModelDescriptor> models = new ArrayList<>();
                        JsonNode mArr = p.get("models");
                        if (mArr != null && mArr.isArray()) {
                            for (JsonNode m : mArr) {
                                JsonNode cap = m.get("capabilities");
                                models.add(new ModelDescriptor(
                                        m.path("id").asText(),
                                        m.path("displayName").asText(),
                                        m.path("providerId").asText(),
                                        cap != null && cap.path("vision").asBoolean(false),
                                        cap == null || cap.path("toolUse").asBoolean(true),
                                        cap != null && cap.path("thinking").asBoolean(false),
                                        cap != null ? cap.path("contextWindow").asInt(128000) : 128000,
                                        cap != null ? cap.path("maxOutputTokens").asInt(8192) : 8192,
                                        cap != null ? cap.path("inputCostPerMtok").asDouble(0.0) : 0.0,
                                        cap != null ? cap.path("outputCostPerMtok").asDouble(0.0) : 0.0
                                ));
                            }
                        }
                        out.add(new ProviderDescriptor(
                                p.path("id").asText(),
                                p.path("name").asText(),
                                p.path("wireProtocol").asText("openai-chat"),
                                p.path("defaultBaseUrl").asText(),
                                p.path("supportsSharing").asBoolean(true),
                                models
                        ));
                    }
                    return out;
                }
            }
        } catch (Exception ignored) {
            // Rust bridge daemon offline: use deterministic fallback catalog matching Rust catalog.rs
        }
        return fallbackProviders();
    }

    @Override
    public LocalDiscoveryReport discoverLocalModels() {
        try {
            String raw = restClient.get().uri("/v1/discovery/local").retrieve().body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode root = objectMapper.readTree(raw);
                List<LocalEndpointStatus> endpoints = new ArrayList<>();
                JsonNode epArr = root.path("endpoints");
                if (epArr.isArray()) {
                    for (JsonNode ep : epArr) {
                        endpoints.add(new LocalEndpointStatus(
                                ep.path("runtime").asText(),
                                ep.path("baseUrl").asText(),
                                ep.path("reachable").asBoolean(false),
                                ep.path("modelCount").asInt(0)
                        ));
                    }
                }
                List<DiscoveredLocalModel> models = new ArrayList<>();
                JsonNode mArr = root.path("models");
                if (mArr.isArray()) {
                    for (JsonNode m : mArr) {
                        Long sizeBytes = m.hasNonNull("sizeBytes") ? m.get("sizeBytes").asLong() : null;
                        String paramSize = m.hasNonNull("parameterSize") ? m.get("parameterSize").asText() : null;
                        models.add(new DiscoveredLocalModel(
                                m.path("id").asText(),
                                m.path("displayName").asText(),
                                m.path("runtime").asText(),
                                m.path("baseUrl").asText(),
                                sizeBytes,
                                paramSize
                        ));
                    }
                }
                return new LocalDiscoveryReport(endpoints, models);
            }
        } catch (Exception ignored) {
            // Bridge offline or probe error: return empty local discovery report cleanly
        }
        return new LocalDiscoveryReport(List.of(), List.of());
    }

    @Override
    public ChatCompletionResult completeChat(ChatCompletionRequest request) {
        return invokeBridgeChat(request, false, null);
    }

    @Override
    public ChatCompletionResult streamChat(ChatCompletionRequest request, Consumer<String> onDelta) {
        return invokeBridgeChat(request, true, onDelta);
    }

    private ChatCompletionResult invokeBridgeChat(
            ChatCompletionRequest request,
            boolean stream,
            Consumer<String> onDelta
    ) {
        if (request == null || request.baseUrl() == null || request.baseUrl().isBlank()) {
            return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge", "Missing upstream baseUrl");
        }
        String protocol = normalizeProtocol(request.protocol());
        String upstreamBase = normalizeUpstreamBase(request.baseUrl(), protocol);
        String model = (request.model() == null || request.model().isBlank()) ? "gpt-4.1" : request.model().trim();

        try {
            String path;
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", model);
            body.put("stream", stream);

            if ("anthropic".equals(protocol)) {
                path = "/v1/messages";
                body.put("max_tokens", 2048);
                body.put("messages", toRoleMessages(request.messages()));
            } else if ("openai-responses".equals(protocol)) {
                path = "/v1/responses";
                body.put("input", toRoleMessages(request.messages()));
            } else {
                path = "/v1/chat/completions";
                body.put("messages", toRoleMessages(request.messages()));
            }

            String payloadJson = objectMapper.writeValueAsString(body);
            HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(bridgeBaseUrl.replaceAll("/+$", "") + path))
                    .timeout(Duration.ofSeconds(60))
                    .header("Content-Type", "application/json")
                    .header("x-mateone-upstream-url", upstreamBase)
                    .header("x-mateone-target-protocol", protocol);

            if (request.apiKey() != null && !request.apiKey().isBlank()) {
                String key = request.apiKey().trim();
                if ("anthropic".equals(protocol)) {
                    reqBuilder.header("x-api-key", key);
                    reqBuilder.header("anthropic-version", "2023-06-01");
                } else {
                    reqBuilder.header("Authorization", "Bearer " + key);
                }
            }

            HttpRequest httpReq = reqBuilder
                    .POST(HttpRequest.BodyPublishers.ofString(payloadJson, StandardCharsets.UTF_8))
                    .build();

            if (!stream) {
                HttpResponse<String> resp = httpClient.send(httpReq, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                    return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge",
                            "Upstream HTTP " + resp.statusCode() + ": " + truncate(resp.body(), 240));
                }
                return parseNonStreamResponse(protocol, resp.body());
            }

            HttpResponse<InputStream> resp = httpClient.send(httpReq, HttpResponse.BodyHandlers.ofInputStream());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                String errText = new String(resp.body().readAllBytes(), StandardCharsets.UTF_8);
                return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge",
                        "Upstream HTTP " + resp.statusCode() + ": " + truncate(errText, 240));
            }
            return parseSseStream(protocol, resp.body(), onDelta);
        } catch (Exception ex) {
            return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge",
                    ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName());
        }
    }

    private ChatCompletionResult parseNonStreamResponse(String protocol, String raw) {
        try {
            JsonNode root = objectMapper.readTree(raw);
            StringBuilder text = new StringBuilder();
            long inTok = 0L;
            long outTok = 0L;
            if ("anthropic".equals(protocol)) {
                for (JsonNode block : root.path("content")) {
                    if ("text".equals(block.path("type").asText())) {
                        text.append(block.path("text").asText(""));
                    }
                }
                inTok = root.path("usage").path("input_tokens").asLong(0L);
                outTok = root.path("usage").path("output_tokens").asLong(0L);
            } else if ("openai-responses".equals(protocol)) {
                text.append(root.path("output_text").asText(""));
                if (text.isEmpty()) {
                    for (JsonNode item : root.path("output")) {
                        for (JsonNode c : item.path("content")) {
                            text.append(c.path("text").asText(""));
                        }
                    }
                }
                inTok = root.path("usage").path("input_tokens").asLong(0L);
                outTok = root.path("usage").path("output_tokens").asLong(0L);
            } else {
                JsonNode choices = root.path("choices");
                if (choices.isArray() && !choices.isEmpty()) {
                    text.append(choices.get(0).path("message").path("content").asText(""));
                }
                inTok = root.path("usage").path("prompt_tokens").asLong(0L);
                outTok = root.path("usage").path("completion_tokens").asLong(0L);
            }
            String out = text.toString();
            if (out.isEmpty()) {
                return new ChatCompletionResult(false, "", inTok, outTok, "rust-llm-bridge", "Empty model response");
            }
            return new ChatCompletionResult(true, out, inTok, outTok, "rust-llm-bridge/" + protocol, null);
        } catch (Exception e) {
            return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge", "Invalid upstream JSON");
        }
    }

    private ChatCompletionResult parseSseStream(
            String protocol,
            InputStream stream,
            Consumer<String> onDelta
    ) throws Exception {
        StringBuilder full = new StringBuilder();
        long inTok = 0L;
        long outTok = 0L;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            String currentEvent = "message";
            StringBuilder dataBuf = new StringBuilder();
            while ((line = reader.readLine()) != null) {
                if (line.isEmpty()) {
                    if (!dataBuf.isEmpty()) {
                        String payload = dataBuf.toString().trim();
                        dataBuf.setLength(0);
                        if (!"[DONE]".equals(payload)) {
                            long[] usage = processSseEvent(protocol, currentEvent, payload, full, onDelta);
                            if (usage[0] > 0) inTok = usage[0];
                            if (usage[1] > 0) outTok = usage[1];
                        }
                    }
                    currentEvent = "message";
                    continue;
                }
                if (line.startsWith("event:")) {
                    currentEvent = line.substring(6).trim();
                } else if (line.startsWith("data:")) {
                    if (!dataBuf.isEmpty()) dataBuf.append('\n');
                    dataBuf.append(line.substring(5).trim());
                }
            }
            if (!dataBuf.isEmpty()) {
                String payload = dataBuf.toString().trim();
                if (!"[DONE]".equals(payload)) {
                    long[] usage = processSseEvent(protocol, currentEvent, payload, full, onDelta);
                    if (usage[0] > 0) inTok = usage[0];
                    if (usage[1] > 0) outTok = usage[1];
                }
            }
        }
        String resultText = full.toString();
        if (resultText.isEmpty()) {
            return new ChatCompletionResult(false, "", inTok, outTok, "rust-llm-bridge", "Stream finished with empty output");
        }
        if (outTok == 0L) {
            outTok = Math.max(1L, resultText.length() / 4L);
        }
        return new ChatCompletionResult(true, resultText, inTok, outTok, "rust-llm-bridge/" + protocol, null);
    }

    private long[] processSseEvent(
            String protocol,
            String eventName,
            String payload,
            StringBuilder full,
            Consumer<String> onDelta
    ) {
        long inTok = 0L;
        long outTok = 0L;
        try {
            JsonNode root = objectMapper.readTree(payload);
            String delta = "";
            if ("anthropic".equals(protocol)) {
                String type = root.path("type").asText(eventName);
                if ("content_block_delta".equals(type)) {
                    delta = root.path("delta").path("text").asText("");
                } else if ("message_delta".equals(type)) {
                    outTok = root.path("usage").path("output_tokens").asLong(0L);
                } else if ("message_start".equals(type)) {
                    inTok = root.path("message").path("usage").path("input_tokens").asLong(0L);
                }
            } else if ("openai-responses".equals(protocol)) {
                String type = root.path("type").asText(eventName);
                if ("response.output_text.delta".equals(type)) {
                    delta = root.path("delta").asText("");
                } else if ("response.completed".equals(type)) {
                    inTok = root.path("response").path("usage").path("input_tokens").asLong(0L);
                    outTok = root.path("response").path("usage").path("output_tokens").asLong(0L);
                }
            } else {
                JsonNode choices = root.path("choices");
                if (choices.isArray() && !choices.isEmpty()) {
                    delta = choices.get(0).path("delta").path("content").asText("");
                }
                if (root.has("usage")) {
                    inTok = root.path("usage").path("prompt_tokens").asLong(0L);
                    outTok = root.path("usage").path("completion_tokens").asLong(0L);
                }
            }
            if (!delta.isEmpty()) {
                full.append(delta);
                if (onDelta != null) {
                    onDelta.accept(delta);
                }
            }
        } catch (Exception ignored) {
            // Skip malformed SSE event frame
        }
        return new long[]{inTok, outTok};
    }

    private static String normalizeProtocol(String raw) {
        if (raw == null || raw.isBlank()) return "openai-chat";
        String lower = raw.trim().toLowerCase(Locale.ROOT);
        if ("anthropic".equals(lower) || "openai-responses".equals(lower) || "openai-chat".equals(lower)) {
            return lower;
        }
        return "openai-chat";
    }

    private static String normalizeUpstreamBase(String baseUrl, String protocol) {
        String clean = baseUrl.trim().replaceAll("/+$", "");
        if (clean.endsWith("/v1")) {
            clean = clean.substring(0, clean.length() - 3);
        }
        return clean;
    }

    private static List<Map<String, String>> toRoleMessages(List<ChatMessage> messages) {
        List<Map<String, String>> out = new ArrayList<>();
        if (messages != null) {
            for (ChatMessage m : messages) {
                if (m.content() != null && !m.content().isBlank()) {
                    String role = (m.role() == null || m.role().isBlank()) ? "user" : m.role().trim();
                    out.add(Map.of("role", role, "content", m.content()));
                }
            }
        }
        return out;
    }

    private static String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }

    private static List<ProviderDescriptor> fallbackProviders() {
        return List.of(
                new ProviderDescriptor("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", true, List.of(
                        new ModelDescriptor("claude-sonnet-4-20250514", "Claude Sonnet 4", "anthropic", true, true, true, 200000, 16384, 3.0, 15.0),
                        new ModelDescriptor("claude-opus-4-20250514", "Claude Opus 4", "anthropic", true, true, true, 200000, 32000, 15.0, 75.0),
                        new ModelDescriptor("claude-haiku-4-5-20251001", "Claude Haiku 4.5", "anthropic", true, true, true, 200000, 8192, 0.8, 4.0)
                )),
                new ProviderDescriptor("openai", "OpenAI", "openai-responses", "https://api.openai.com/v1", true, List.of(
                        new ModelDescriptor("gpt-5", "GPT-5", "openai", true, true, true, 256000, 32768, 2.5, 10.0),
                        new ModelDescriptor("gpt-4.1", "GPT-4.1", "openai", true, true, false, 1000000, 32768, 2.0, 8.0)
                )),
                new ProviderDescriptor("openai-codex", "ChatGPT / Codex Subscription", "openai-responses", "https://chatgpt.com/backend-api/codex", true, List.of(
                        new ModelDescriptor("gpt-5-codex", "GPT-5 Codex", "openai-codex", true, true, true, 256000, 32768, 0.0, 0.0)
                )),
                new ProviderDescriptor("google-gemini", "Google Gemini", "google-genai", "https://generativelanguage.googleapis.com/v1beta", true, List.of(
                        new ModelDescriptor("gemini-2.5-pro", "Gemini 2.5 Pro", "google-gemini", true, true, true, 1048576, 65536, 1.25, 10.0),
                        new ModelDescriptor("gemini-2.5-flash", "Gemini 2.5 Flash", "google-gemini", true, true, true, 1048576, 65536, 0.15, 0.6)
                )),
                new ProviderDescriptor("deepseek", "DeepSeek", "openai-chat", "https://api.deepseek.com/v1", true, List.of(
                        new ModelDescriptor("deepseek-chat", "DeepSeek V3", "deepseek", false, true, false, 128000, 8192, 0.27, 1.1),
                        new ModelDescriptor("deepseek-reasoner", "DeepSeek R1", "deepseek", false, true, true, 128000, 16384, 0.55, 2.19)
                )),
                new ProviderDescriptor("qwen", "Alibaba Qwen / DashScope", "openai-chat", "https://dashscope.aliyuncs.com/compatible-mode/v1", true, List.of(
                        new ModelDescriptor("qwen3-coder-plus", "Qwen3 Coder Plus", "qwen", false, true, true, 262144, 16384, 0.5, 2.0)
                )),
                new ProviderDescriptor("xai", "xAI Grok", "openai-responses", "https://api.x.ai/v1", true, List.of(
                        new ModelDescriptor("grok-4", "Grok 4", "xai", true, true, true, 256000, 32768, 3.0, 15.0)
                )),
                new ProviderDescriptor("ollama", "Ollama (Local)", "openai-chat", "http://127.0.0.1:11434/v1", true, List.of(
                        new ModelDescriptor("qwen3-coder:32b", "Qwen3 Coder 32B", "ollama", false, true, true, 131072, 16384, 0.0, 0.0)
                )),
                new ProviderDescriptor("llama-cpp", "llama.cpp Server (Local)", "openai-chat", "http://127.0.0.1:8088/v1", true, List.of(
                        new ModelDescriptor("local-gguf", "Local GGUF Model", "llama-cpp", false, true, false, 65536, 8192, 0.0, 0.0)
                )),
                new ProviderDescriptor("lm-studio", "LM Studio (Local)", "openai-chat", "http://127.0.0.1:1234/v1", true, List.of(
                        new ModelDescriptor("lmstudio-local", "LM Studio Loaded Model", "lm-studio", false, true, false, 65536, 8192, 0.0, 0.0)
                )),
                new ProviderDescriptor("openrouter", "OpenRouter", "openai-chat", "https://openrouter.ai/api/v1", true, List.of(
                        new ModelDescriptor("anthropic/claude-sonnet-4", "Claude Sonnet 4 (OpenRouter)", "openrouter", true, true, true, 200000, 16384, 3.0, 15.0)
                )),
                new ProviderDescriptor("custom", "Custom BYOK Provider", "openai-chat", "https://api.example.com/v1", true, List.of())
        );
    }

    public String getBridgeBaseUrl() {
        return bridgeBaseUrl;
    }
}
