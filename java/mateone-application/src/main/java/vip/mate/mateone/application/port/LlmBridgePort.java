package vip.mate.mateone.application.port;

import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

public interface LlmBridgePort {
    record ProviderDescriptor(
            String id,
            String name,
            String nameEn,
            String category,
            String protocol,
            String defaultBaseUrl,
            String docsUrl,
            String brandKind,
            boolean isLocal,
            boolean supportsSharing,
            boolean supportsFastMode,
            boolean supportsSubscription,
            Map<String, String> runtimes,
            List<ModelDescriptor> models
    ) {
        public ProviderDescriptor(
                String id,
                String name,
                String protocol,
                String defaultBaseUrl,
                boolean supportsSharing,
                List<ModelDescriptor> models
        ) {
            this(id, name, name, "gateway", protocol, defaultBaseUrl, null, id, false, supportsSharing, false, false, Map.of(), models);
        }
    }

    record ModelDescriptor(
            String id,
            String displayName,
            String providerId,
            String vendor,
            String modality,
            boolean vision,
            boolean toolUse,
            boolean thinking,
            List<String> effortLevels,
            String defaultEffort,
            int contextWindow,
            int maxOutputTokens,
            double inputCostPerMtok,
            double outputCostPerMtok
    ) {
        public ModelDescriptor(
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
            this(
                    id,
                    displayName,
                    providerId,
                    providerId,
                    "chat",
                    vision,
                    toolUse,
                    thinking,
                    thinking ? List.of("low", "medium", "high") : List.of(),
                    thinking ? "high" : null,
                    contextWindow,
                    maxOutputTokens,
                    inputCostPerMtok,
                    outputCostPerMtok
            );
        }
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
            String parameterSize,
            String ownedBy,
            String magpieLabel,
            Integer contextWindow,
            String discoveredName,
            String supplierLabel,
            Boolean opaqueModelId,
            Integer maxOutputTokens,
            Boolean supportsVision,
            Boolean supportsTools,
            Boolean supportsReasoning,
            List<String> supportedEfforts,
            String nativeProtocol,
            Double inputCostPerMtok,
            Double outputCostPerMtok,
            Double cacheReadCostPerMtok,
            Double cacheWriteCostPerMtok
    ) {
        public DiscoveredLocalModel(
                String id,
                String displayName,
                String runtime,
                String baseUrl,
                Long sizeBytes,
                String parameterSize,
                String ownedBy,
                String magpieLabel,
                Integer contextWindow
        ) {
            this(
                    id, displayName, runtime, baseUrl, sizeBytes, parameterSize, ownedBy,
                    magpieLabel, contextWindow, null, null, null, null, null, null, null,
                    null, null, null, null, null, null
            );
        }
    }

    record LocalDiscoveryReport(
            List<LocalEndpointStatus> endpoints,
            List<DiscoveredLocalModel> models
    ) {
    }

    record ProbeProviderRequest(
            String baseUrl,
            String apiKey,
            String protocol
    ) {
    }

    record ProbeProviderResult(
            boolean reachable,
            String detectedProtocol,
            Integer statusCode,
            int modelsCount,
            boolean isMagpie,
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

    default ProbeProviderResult probeProviderModels(ProbeProviderRequest request) {
        return new ProbeProviderResult(false, "openai-chat", null, 0, false, List.of());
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
