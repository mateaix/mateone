package vip.mate.mateone.application.workflow;

import vip.mate.mateone.application.port.WorkflowDefinitionCodecPort;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.workflow.DagValidator;
import vip.mate.mateone.domain.workflow.WorkflowDag;
import vip.mate.mateone.domain.workflow.WorkflowNode;
import vip.mate.mateone.domain.workflow.WorkflowRepository;
import vip.mate.mateone.domain.workflow.WorkflowRun;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

public class WorkflowApplicationService {

    public record CreateDagCommand(String tenantId, String name, String description, String definitionJson) {
    }

    public record ApproveNodeCommand(Boolean approved) {
    }

    public record WorkflowRunView(
            WorkflowRun run,
            List<List<String>> waves,
            Map<String, String> nodeStates
    ) {
    }

    private final WorkflowRepository workflowRepository;
    private final WorkflowDefinitionCodecPort codec;

    public WorkflowApplicationService(
            WorkflowRepository workflowRepository,
            WorkflowDefinitionCodecPort codec
    ) {
        this.workflowRepository = workflowRepository;
        this.codec = codec;
    }

    public WorkflowDag createDag(String accountId, CreateDagCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()
                || cmd.definitionJson() == null || cmd.definitionJson().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.workflow.fields_required",
                    "name and definitionJson are required");
        }
        WorkflowDefinitionCodecPort.ParsedDag parsed = codec.parseDefinition(cmd.definitionJson());
        DagValidator.validateAndComputeWaves(parsed.nodes(), parsed.edges());
        long now = Instant.now().toEpochMilli();
        return workflowRepository.saveDag(new WorkflowDag(
                UUID.randomUUID().toString(),
                cmd.tenantId(),
                accountId,
                cmd.name().trim(),
                cmd.description(),
                cmd.definitionJson(),
                "active",
                now,
                now
        ));
    }

    public List<WorkflowDag> listDags(String accountId) {
        return workflowRepository.findDagsByAccountId(accountId);
    }

    public void deleteDag(String accountId, String dagId) {
        WorkflowDag dag = workflowRepository.findDagByIdAndAccountId(dagId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.workflow.dag_not_found",
                        Map.of("dagId", String.valueOf(dagId)),
                        "Workflow DAG not found: " + dagId));
        workflowRepository.deleteDagByIdAndAccountId(dag.id(), accountId);
    }

    public WorkflowRunView startRun(String accountId, String dagId) {
        WorkflowDag dag = workflowRepository.findDagByIdAndAccountId(dagId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.workflow.dag_not_found",
                        Map.of("dagId", String.valueOf(dagId)),
                        "Workflow DAG not found: " + dagId));
        WorkflowDefinitionCodecPort.ParsedDag parsed = codec.parseDefinition(dag.definitionJson());
        List<List<String>> waves = DagValidator.validateAndComputeWaves(parsed.nodes(), parsed.edges());
        Map<String, WorkflowNode> nodeById = parsed.nodes().stream()
                .collect(Collectors.toMap(n -> n.id().trim(), n -> n));

        Map<String, String> states = new LinkedHashMap<>();
        for (WorkflowNode n : parsed.nodes()) {
            states.put(n.id().trim(), "PENDING");
        }

        String runStatus = advanceWaves(waves, nodeById, states);
        long now = Instant.now().toEpochMilli();
        Long finishedAt = "COMPLETED".equals(runStatus) ? now : null;
        WorkflowRun saved = workflowRepository.saveRun(new WorkflowRun(
                UUID.randomUUID().toString(),
                dag.id(),
                dag.tenantId(),
                accountId,
                runStatus,
                codec.writeNodeStates(states),
                now,
                finishedAt
        ));
        return new WorkflowRunView(saved, waves, states);
    }

    public WorkflowRunView approveNode(String accountId, String runId, String nodeId, boolean approved) {
        WorkflowRun run = workflowRepository.findRunByIdAndAccountId(runId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.workflow.run_not_found",
                        Map.of("runId", String.valueOf(runId)),
                        "Workflow run not found: " + runId));
        WorkflowDag dag = workflowRepository.findDagByIdAndAccountId(run.dagId(), accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.workflow.dag_not_found",
                        Map.of("dagId", String.valueOf(run.dagId())),
                        "Workflow DAG not found: " + run.dagId()));
        WorkflowDefinitionCodecPort.ParsedDag parsed = codec.parseDefinition(dag.definitionJson());
        List<List<String>> waves = DagValidator.validateAndComputeWaves(parsed.nodes(), parsed.edges());
        Map<String, WorkflowNode> nodeById = parsed.nodes().stream()
                .collect(Collectors.toMap(n -> n.id().trim(), n -> n));
        Map<String, String> states = codec.readNodeStates(run.nodeStatesJson());

        String current = states.get(nodeId);
        if (!"WAITING_APPROVAL".equals(current)) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.workflow.node_not_awaiting_approval",
                    Map.of("nodeId", String.valueOf(nodeId)),
                    "Node is not awaiting approval: " + nodeId);
        }

        long now = Instant.now().toEpochMilli();
        if (!approved) {
            states.put(nodeId, "REJECTED");
            WorkflowRun failed = workflowRepository.saveRun(
                    run.withStatusAndStates("FAILED", codec.writeNodeStates(states), now)
            );
            return new WorkflowRunView(failed, waves, states);
        }

        states.put(nodeId, "COMPLETED");
        String nextStatus = advanceWaves(waves, nodeById, states);
        Long finishedAt = "COMPLETED".equals(nextStatus) ? now : null;
        WorkflowRun updated = workflowRepository.saveRun(
                run.withStatusAndStates(nextStatus, codec.writeNodeStates(states), finishedAt)
        );
        return new WorkflowRunView(updated, waves, states);
    }

    public WorkflowRunView getRun(String accountId, String runId) {
        WorkflowRun run = workflowRepository.findRunByIdAndAccountId(runId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.workflow.run_not_found",
                        Map.of("runId", String.valueOf(runId)),
                        "Workflow run not found: " + runId));
        WorkflowDag dag = workflowRepository.findDagByIdAndAccountId(run.dagId(), accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.workflow.dag_not_found",
                        Map.of("dagId", String.valueOf(run.dagId())),
                        "Workflow DAG not found: " + run.dagId()));
        WorkflowDefinitionCodecPort.ParsedDag parsed = codec.parseDefinition(dag.definitionJson());
        List<List<String>> waves = DagValidator.validateAndComputeWaves(parsed.nodes(), parsed.edges());
        return new WorkflowRunView(run, waves, codec.readNodeStates(run.nodeStatesJson()));
    }

    public List<WorkflowRun> listRuns(String accountId, String dagId) {
        return workflowRepository.findRunsByDagIdAndAccountId(dagId, accountId);
    }

    private static String advanceWaves(
            List<List<String>> waves,
            Map<String, WorkflowNode> nodeById,
            Map<String, String> states
    ) {
        for (List<String> wave : waves) {
            boolean wavePaused = false;
            for (String nodeId : wave) {
                String state = states.getOrDefault(nodeId, "PENDING");
                if ("COMPLETED".equals(state)) {
                    continue;
                }
                WorkflowNode node = nodeById.get(nodeId);
                String type = node == null || node.nodeType() == null
                        ? "AGENT"
                        : node.nodeType().trim().toUpperCase();
                if ("APPROVAL".equals(type)) {
                    states.put(nodeId, "WAITING_APPROVAL");
                    wavePaused = true;
                } else {
                    states.put(nodeId, "COMPLETED");
                }
            }
            if (wavePaused) {
                return "WAITING_APPROVAL";
            }
        }
        return "COMPLETED";
    }
}
