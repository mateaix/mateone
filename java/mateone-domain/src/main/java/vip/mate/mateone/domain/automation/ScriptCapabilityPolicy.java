package vip.mate.mateone.domain.automation;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Cindy parity capability allowlist for sandboxed scheduler scripts.
 */
public final class ScriptCapabilityPolicy {

    public static final Set<String> ALLOWED_CAPABILITIES = Set.of(
            "github.read",
            "github.write",
            "gitlab.read",
            "jira.read",
            "feishu.read",
            "sessions.dispatch",
            "memory.read",
            "memory.write",
            "workspace.read"
    );

    public record CapabilityDecision(
            boolean allowed,
            List<String> granted,
            List<String> denied,
            String reason
    ) {
    }

    private ScriptCapabilityPolicy() {
    }

    public static CapabilityDecision evaluate(List<String> requestedCapabilities) {
        if (requestedCapabilities == null || requestedCapabilities.isEmpty()) {
            return new CapabilityDecision(true, List.of(), List.of(), "No extra capabilities requested");
        }
        List<String> granted = new ArrayList<>();
        List<String> denied = new ArrayList<>();
        for (String cap : requestedCapabilities) {
            if (cap == null || cap.isBlank()) {
                continue;
            }
            String normalized = cap.trim().toLowerCase();
            if (ALLOWED_CAPABILITIES.contains(normalized)) {
                granted.add(normalized);
            } else {
                denied.add(normalized);
            }
        }
        boolean allowed = denied.isEmpty();
        String reason = allowed
                ? "All requested script capabilities permitted"
                : "Denied privileged/unknown capabilities: " + String.join(", ", denied);
        return new CapabilityDecision(allowed, List.copyOf(granted), List.copyOf(denied), reason);
    }
}
