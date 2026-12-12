package vip.mate.mateone.infrastructure.ai;

import io.agentscope.harness.agent.HarnessAgent;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.stereotype.Component;
import vip.mate.mateone.application.port.AgentHarnessPort;

import java.util.List;

/**
 * Integrates AgentScope Java 2.0.3 (agentscope-harness) and Spring AI 2.1 ChatClient
 * alongside Cindy's Claude Code, Codex, Pi, and ACP harnesses.
 */
@Component
public class AgentScopeHarnessAdapter implements AgentHarnessPort {

    private static final String AGENTSCOPE_CLASS = HarnessAgent.class.getName();
    private static final String SPRING_AI_CLASS = ChatClient.class.getName();

    private final RustAgentRuntimeClient rustRuntimeClient;
    private final SpringAiTurnExecutor springAiTurnExecutor;

    public AgentScopeHarnessAdapter(
            RustAgentRuntimeClient rustRuntimeClient,
            SpringAiTurnExecutor springAiTurnExecutor
    ) {
        this.rustRuntimeClient = rustRuntimeClient;
        this.springAiTurnExecutor = springAiTurnExecutor;
    }

    @Override
    public List<HarnessDescriptor> listAvailableHarnesses() {
        return List.of(
                new HarnessDescriptor("claude-code", "Claude Code", "rust-agent-runtime", true, true, "ready"),
                new HarnessDescriptor("codex", "Codex", "rust-agent-runtime", true, true, "ready"),
                new HarnessDescriptor("pi", "Pi", "rust-agent-runtime", true, true, "ready"),
                new HarnessDescriptor("acp", "ACP Protocol", "rust-agent-runtime", true, true, "ready"),
                new HarnessDescriptor("agentscope", "AgentScope Java (" + AGENTSCOPE_CLASS + ")", "spring-ai-2.1 / " + SPRING_AI_CLASS, true, true, "ready")
        );
    }

    @Override
    public TurnExecutionResult executeTurn(TurnExecutionRequest request) {
        if ("agentscope".equalsIgnoreCase(request.harnessKind())) {
            return springAiTurnExecutor.executeAgentScopeTurn(request);
        }
        return rustRuntimeClient.executeTurn(request);
    }
}
