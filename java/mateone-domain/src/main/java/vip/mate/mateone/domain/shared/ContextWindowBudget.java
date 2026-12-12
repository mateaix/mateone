package vip.mate.mateone.domain.shared;

import java.util.List;

public record ContextWindowBudget(
        long usedTokens,
        long limitTokens
) {
    public record RegionEndpoint(
            String id,
            String name,
            String apiBaseUrl,
            String relayWsUrl,
            boolean defaultRegion
    ) {
    }

    public long remainingTokens() {
        return Math.max(0L, limitTokens - usedTokens);
    }

    public double utilizationPct() {
        if (limitTokens <= 0L) {
            return 100.0;
        }
        return Math.min(100.0, Math.max(0.0, (usedTokens * 100.0) / limitTokens));
    }

    public boolean shouldCompact(double thresholdPct) {
        return utilizationPct() >= thresholdPct;
    }

    public static List<RegionEndpoint> regionDirectory() {
        return List.of(
                new RegionEndpoint(
                        "global",
                        "Global (US / Edge)",
                        "https://api.mateone.dev",
                        "wss://relay.mateone.dev/ws/device-link",
                        true
                ),
                new RegionEndpoint(
                        "cn",
                        "China Mainland",
                        "https://cn-api.mate.vip",
                        "wss://cn-relay.mate.vip/ws/device-link",
                        false
                ),
                new RegionEndpoint(
                        "eu",
                        "Europe (Frankfurt)",
                        "https://eu-api.mateone.dev",
                        "wss://eu-relay.mateone.dev/ws/device-link",
                        false
                )
        );
    }

    public static RegionEndpoint resolveRegion(String regionId) {
        if (regionId == null || regionId.isBlank()) {
            return regionDirectory().get(0);
        }
        return regionDirectory().stream()
                .filter(r -> r.id().equalsIgnoreCase(regionId.trim()))
                .findFirst()
                .orElseGet(() -> regionDirectory().get(0));
    }
}
