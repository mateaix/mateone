package vip.mate.mateone.domain.workflow;

import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class DagValidator {

    private static final Set<String> VALID_NODE_TYPES = Set.of(
            "AGENT", "TOOL", "BRANCH", "APPROVAL", "FAN_OUT", "MERGE"
    );

    private DagValidator() {
    }

    public static List<List<String>> validateAndComputeWaves(
            List<WorkflowNode> nodes,
            List<WorkflowEdge> edges
    ) {
        if (nodes == null || nodes.isEmpty()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.workflow.dag_empty",
                    "Workflow DAG must contain at least one node");
        }
        Map<String, WorkflowNode> nodeMap = new LinkedHashMap<>();
        Map<String, Integer> inDegree = new LinkedHashMap<>();
        Map<String, List<String>> adjacency = new LinkedHashMap<>();

        for (WorkflowNode node : nodes) {
            if (node == null || node.id() == null || node.id().isBlank()) {
                throw new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.workflow.node_id_required",
                        "Workflow node id is required");
            }
            String id = node.id().trim();
            if (nodeMap.containsKey(id)) {
                throw new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.workflow.node_id_duplicate",
                        Map.of("nodeId", id),
                        "Duplicate workflow node id: " + id);
            }
            String type = node.nodeType() == null ? "AGENT" : node.nodeType().trim().toUpperCase();
            if (!VALID_NODE_TYPES.contains(type)) {
                throw new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.workflow.node_type_unsupported",
                        Map.of("nodeType", String.valueOf(node.nodeType())),
                        "Unsupported workflow nodeType: " + node.nodeType());
            }
            nodeMap.put(id, node);
            inDegree.put(id, 0);
            adjacency.put(id, new ArrayList<>());
        }

        if (edges != null) {
            Set<String> seenEdges = new LinkedHashSet<>();
            for (WorkflowEdge edge : edges) {
                if (edge == null || edge.fromNodeId() == null || edge.toNodeId() == null) {
                    throw new DomainException(
                            ErrorCode.BAD_REQUEST,
                            "error.workflow.edge_endpoints_required",
                            "Workflow edge endpoints are required");
                }
                String from = edge.fromNodeId().trim();
                String to = edge.toNodeId().trim();
                if (!nodeMap.containsKey(from) || !nodeMap.containsKey(to)) {
                    throw new DomainException(
                            ErrorCode.BAD_REQUEST,
                            "error.workflow.edge_unknown_node",
                            Map.of("from", from, "to", to),
                            "Workflow edge references unknown node: " + from + " -> " + to);
                }
                if (from.equals(to)) {
                    throw new DomainException(
                            ErrorCode.BAD_REQUEST,
                            "error.workflow.edge_self_loop",
                            Map.of("nodeId", from),
                            "Self-loop edge not permitted on node: " + from);
                }
                if (seenEdges.add(from + "->" + to)) {
                    adjacency.get(from).add(to);
                    inDegree.put(to, inDegree.get(to) + 1);
                }
            }
        }

        List<List<String>> waves = new ArrayList<>();
        List<String> frontier = inDegree.entrySet().stream()
                .filter(e -> e.getValue() == 0)
                .map(Map.Entry::getKey)
                .toList();

        int visited = 0;
        while (!frontier.isEmpty()) {
            waves.add(frontier);
            visited += frontier.size();
            List<String> nextFrontier = new ArrayList<>();
            for (String nodeId : frontier) {
                for (String target : adjacency.get(nodeId)) {
                    int updated = inDegree.get(target) - 1;
                    inDegree.put(target, updated);
                    if (updated == 0) {
                        nextFrontier.add(target);
                    }
                }
            }
            frontier = nextFrontier;
        }

        if (visited != nodeMap.size()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.workflow.cycle_detected",
                    "Workflow DAG contains a cycle");
        }
        return waves;
    }
}
