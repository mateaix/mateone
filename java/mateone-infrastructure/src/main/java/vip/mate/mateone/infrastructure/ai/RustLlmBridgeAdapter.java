package vip.mate.mateone.infrastructure.ai;

import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

@Component
public class RustLlmBridgeAdapter implements LlmBridgePort {

    private final RestClient restClient;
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
