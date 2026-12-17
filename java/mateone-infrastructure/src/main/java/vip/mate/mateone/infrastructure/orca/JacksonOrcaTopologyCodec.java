package vip.mate.mateone.infrastructure.orca;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.OrcaTopologyCodecPort;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Component
public class JacksonOrcaTopologyCodec implements OrcaTopologyCodecPort {

    private final ObjectMapper objectMapper;

    public JacksonOrcaTopologyCodec(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public TopologySpec parseTopology(String topologyJson) {
        if (topologyJson == null || topologyJson.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.topology_blank",
                    "topologyJson must not be blank");
        }
        try {
            JsonNode root = objectMapper.readTree(topologyJson);
            String leadHarness = "claude-code";
            JsonNode workersNode;
            if (root.isArray()) {
                workersNode = root;
            } else if (root.isObject()) {
                if (root.hasNonNull("leadHarness") && !root.get("leadHarness").asText().isBlank()) {
                    leadHarness = root.get("leadHarness").asText().trim();
                }
                workersNode = root.get("workers");
            } else {
                throw new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.orca.topology_invalid",
                        "Invalid Orca topology JSON");
            }

            List<WorkerSpec> workers = new ArrayList<>();
            if (workersNode != null && workersNode.isArray()) {
                for (JsonNode n : workersNode) {
                    String name = textOrNull(n, "name");
                    if (name == null || name.isBlank()) {
                        continue;
                    }
                    workers.add(new WorkerSpec(
                            name.trim(),
                            defaultText(n, "role", "implementer"),
                            defaultText(n, "harnessKind", "codex"),
                            textOrNull(n, "modelId"),
                            textOrNull(n, "worktreePath"),
                            textOrNull(n, "hostDeviceId")
                    ));
                }
            }
            return new TopologySpec(leadHarness, workers);
        } catch (DomainException e) {
            throw e;
        } catch (Exception e) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.topology_malformed",
                    Map.of("detail", String.valueOf(e.getMessage())),
                    "Malformed Orca topology JSON: " + e.getMessage());
        }
    }

    private static String textOrNull(JsonNode node, String field) {
        if (node == null || !node.hasNonNull(field)) {
            return null;
        }
        String val = node.get(field).asText();
        return val == null || val.isBlank() ? null : val;
    }

    private static String defaultText(JsonNode node, String field, String fallback) {
        String val = textOrNull(node, field);
        return val != null ? val.trim() : fallback;
    }
}
