package vip.mate.mateone.infrastructure.ai;

import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.util.List;

@Component
public class RustLlmBridgeAdapter implements LlmBridgePort {

    private final RestClient restClient;
    private final String bridgeBaseUrl;

    public RustLlmBridgeAdapter(MateOneProperties properties) {
        this.bridgeBaseUrl = properties.getRust().getBridgeUrl();
        this.restClient = RestClient.builder()
                .baseUrl(this.bridgeBaseUrl)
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
        // Fallback deterministic catalog matching Rust mateone-llm-bridge when bridge daemon is offline;
        // Round 2 wires live /v1/catalog/providers sync directly with mateone-llm-bridge.
        return List.of(
                new ProviderDescriptor("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", true, List.of(
                        new ModelDescriptor("claude-sonnet-4-20250514", "Claude Sonnet 4", "anthropic", true, true, true, 200000, 16384, 3.0, 15.0),
                        new ModelDescriptor("claude-opus-4-20250514", "Claude Opus 4", "anthropic", true, true, true, 200000, 32000, 15.0, 75.0)
                )),
                new ProviderDescriptor("openai", "OpenAI", "openai-responses", "https://api.openai.com/v1", true, List.of(
                        new ModelDescriptor("gpt-5", "GPT-5", "openai", true, true, true, 256000, 32768, 2.5, 10.0),
                        new ModelDescriptor("gpt-4.1", "GPT-4.1", "openai", true, true, false, 1000000, 32768, 2.0, 8.0)
                )),
                new ProviderDescriptor("ollama", "Ollama (Local)", "openai-chat", "http://127.0.0.1:11434/v1", true, List.of(
                        new ModelDescriptor("qwen3-coder:32b", "Qwen3 Coder 32B", "ollama", false, true, true, 131072, 16384, 0.0, 0.0)
                ))
        );
    }

    public String getBridgeBaseUrl() {
        return bridgeBaseUrl;
    }
}
