package vip.mate.mateone.application.port;

import vip.mate.mateone.domain.workflow.WorkflowEdge;
import vip.mate.mateone.domain.workflow.WorkflowNode;

import java.util.List;
import java.util.Map;

public interface WorkflowDefinitionCodecPort {

    record ParsedDag(List<WorkflowNode> nodes, List<WorkflowEdge> edges) {
    }

    ParsedDag parseDefinition(String definitionJson);

    Map<String, String> readNodeStates(String nodeStatesJson);

    String writeNodeStates(Map<String, String> nodeStates);
}
