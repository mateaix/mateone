package vip.mate.mateone.application.port;

import java.util.List;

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

    boolean isHealthy();
    List<ProviderDescriptor> listBuiltinProviders();
}
