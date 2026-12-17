package vip.mate.mateone.infrastructure.workflow;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.WorkflowDefinitionCodecPort;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.workflow.WorkflowEdge;
import vip.mate.mateone.domain.workflow.WorkflowNode;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Component
public class JacksonWorkflowDefinitionCodec implements WorkflowDefinitionCodecPort {

    private final ObjectMapper objectMapper;

    public JacksonWorkflowDefinitionCodec(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public ParsedDag parseDefinition(String definitionJson) {
        if (definitionJson == null || definitionJson.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.workflow.definition_blank",
                    "definitionJson must not be blank");
        }
        try {
            JsonNode root = objectMapper.readTree(definitionJson);
            List<WorkflowNode> nodes = new ArrayList<>();
            JsonNode nodesNode = root.get("nodes");
            if (nodesNode != null && nodesNode.isArray()) {
                for (JsonNode n : nodesNode) {
                    String id = textOrNull(n, "id");
                    String label = textOrNull(n, "label");
                    String nodeType = textOrNull(n, "nodeType");
                    JsonNode cfgNode = n.get("config");
                    String cfgJson = cfgNode != null && !cfgNode.isNull()
                            ? objectMapper.writeValueAsString(cfgNode)
                            : "{}";
                    int maxRetries = n.hasNonNull("maxRetries") ? n.get("maxRetries").asInt(1) : 1;
                    nodes.add(new WorkflowNode(
                            id,
                            label == null || label.isBlank() ? id : label,
                            nodeType == null || nodeType.isBlank() ? "AGENT" : nodeType,
                            cfgJson,
                            maxRetries
                    ));
                }
            }

            List<WorkflowEdge> edges = new ArrayList<>();
            JsonNode edgesNode = root.get("edges");
            if (edgesNode != null && edgesNode.isArray()) {
                for (JsonNode e : edgesNode) {
                    edges.add(new WorkflowEdge(
                            textOrNull(e, "from"),
                            textOrNull(e, "to"),
                            textOrNull(e, "condition")
                    ));
                }
            }
            return new ParsedDag(nodes, edges);
        } catch (DomainException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.workflow.definition_invalid",
                    Map.of("detail", String.valueOf(ex.getMessage())),
                    "Invalid workflow definitionJson: " + ex.getMessage());
        }
    }

    @Override
    public Map<String, String> readNodeStates(String nodeStatesJson) {
        Map<String, String> out = new LinkedHashMap<>();
        if (nodeStatesJson == null || nodeStatesJson.isBlank()) {
            return out;
        }
        try {
            JsonNode root = objectMapper.readTree(nodeStatesJson);
            if (root.isObject()) {
                root.properties().forEach(entry -> out.put(entry.getKey(), entry.getValue().asText("PENDING")));
            }
            return out;
        } catch (Exception ex) {
            throw new DomainException(
                    ErrorCode.INTERNAL_ERROR,
                    "error.workflow.node_states_read_failed",
                    "Failed to read node states");
        }
    }

    @Override
    public String writeNodeStates(Map<String, String> nodeStates) {
        try {
            return objectMapper.writeValueAsString(nodeStates);
        } catch (Exception ex) {
            throw new DomainException(
                    ErrorCode.INTERNAL_ERROR,
                    "error.workflow.node_states_write_failed",
                    "Failed to serialize node states");
        }
    }

    private static String textOrNull(JsonNode node, String field) {
        if (node == null || !node.hasNonNull(field)) {
            return null;
        }
        String text = node.get(field).asText();
        return text == null ? null : text.trim();
    }
}
