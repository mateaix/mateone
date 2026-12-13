package vip.mate.mateone.application.port;

import java.util.List;
import java.util.function.Consumer;

public interface LlmBridgePort {
    record ProviderDescriptor(
            String id,
            String name,
            String protocol,
            String defaultBaseUrl,
            boolean supportsSharing,
            List<ModelDescriptor> models
    ) {
    }

    record ModelDescriptor(
            String id,
            String displayName,
            String providerId,
            boolean vision,
            boolean toolUse,
            boolean thinking,
            int contextWindow,
            int maxOutputTokens,
            double inputCostPerMtok,
            double outputCostPerMtok
    ) {
    }

    record LocalEndpointStatus(
            String runtime,
            String baseUrl,
            boolean reachable,
            int modelCount
    ) {
    }

    record DiscoveredLocalModel(
            String id,
            String displayName,
            String runtime,
            String baseUrl,
            Long sizeBytes,
            String parameterSize
    ) {
    }

    record LocalDiscoveryReport(
            List<LocalEndpointStatus> endpoints,
            List<DiscoveredLocalModel> models
    ) {
    }

    record ChatMessage(
            String role,
            String content
    ) {
    }

    record ChatCompletionRequest(
            String protocol,
            String baseUrl,
            String apiKey,
            String model,
            List<ChatMessage> messages
    ) {
    }

    record ChatCompletionResult(
            boolean live,
            String content,
            long inputTokens,
            long outputTokens,
            String engine,
            String errorMessage
    ) {
    }

    boolean isHealthy();

    List<ProviderDescriptor> listBuiltinProviders();

    default LocalDiscoveryReport discoverLocalModels() {
        return new LocalDiscoveryReport(List.of(), List.of());
    }

    default ChatCompletionResult completeChat(ChatCompletionRequest request) {
        return new ChatCompletionResult(false, "", 0L, 0L, "offline", "not_implemented");
    }

    default ChatCompletionResult streamChat(ChatCompletionRequest request, Consumer<String> onDelta) {
        ChatCompletionResult res = completeChat(request);
        if (res.live() && res.content() != null && !res.content().isBlank() && onDelta != null) {
            onDelta.accept(res.content());
        }
        return res;
    }
}
