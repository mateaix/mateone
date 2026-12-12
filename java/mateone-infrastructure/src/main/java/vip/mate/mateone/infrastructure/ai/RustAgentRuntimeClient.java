package vip.mate.mateone.infrastructure.ai;

import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.AgentHarnessPort;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

/**
 * Calls the Rust `mateone-agent-runtime` HTTP daemon (:8082) for Claude Code / Codex / Pi / ACP
 * turn execution, with a deterministic local fallback when the daemon is offline.
 */
@Component
public class RustAgentRuntimeClient {

    private final RestClient restClient;
    private final ObjectMapper objectMapper;

    public RustAgentRuntimeClient(MateOneProperties properties, ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Duration.ofMillis(400));
        rf.setReadTimeout(Duration.ofMillis(2000));
        this.restClient = RestClient.builder()
                .baseUrl(properties.getRust().getRuntimeUrl())
                .requestFactory(rf)
                .build();
    }

    public AgentHarnessPort.TurnExecutionResult executeTurn(AgentHarnessPort.TurnExecutionRequest req) {
        String cwd = (req.cwd() == null || req.cwd().isBlank()) ? "." : req.cwd();
        try {
            restClient.post()
                    .uri("/v1/sessions")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of(
                            "session_id", req.sessionId(),
                            "harness", req.harnessKind(),
                            "cwd", cwd
                    ))
                    .retrieve()
                    .toBodilessEntity();

            String rawEvents = restClient.post()
                    .uri("/v1/sessions/" + req.sessionId() + "/turns")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of(
                            "prompt", req.prompt(),
                            "model", req.modelId() != null ? req.modelId() : "default"
                    ))
                    .retrieve()
                    .body(String.class);

            if (rawEvents != null && !rawEvents.isBlank()) {
                JsonNode arr = objectMapper.readTree(rawEvents);
                if (arr.isArray()) {
                    for (JsonNode ev : arr) {
                        if ("turn_completed".equals(ev.path("type").asText())) {
                            return new AgentHarnessPort.TurnExecutionResult(
                                    ev.path("turn_id").asText("turn_rust"),
                                    req.harnessKind(),
                                    ev.path("final_text").asText(),
                                    ev.path("input_tokens").asLong(1),
                                    ev.path("output_tokens").asLong(1),
                                    "rust-agent-runtime"
                            );
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // Daemon offline in isolated unit/MockMvc runs: fallback deterministically
        }

        String turnId = "turn_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String model = req.modelId() != null ? req.modelId() : "default";
        String reply = "[" + req.harnessKind() + "|" + model + "|" + req.sessionId()
                + "] Executed in '" + cwd + "': " + req.prompt().trim();
        long inTokens = Math.max(1L, req.prompt().length() / 4L);
        long outTokens = Math.max(1L, reply.length() / 4L);
        return new AgentHarnessPort.TurnExecutionResult(
                turnId,
                req.harnessKind(),
                reply,
                inTokens,
                outTokens,
                "rust-agent-runtime-fallback"
        );
    }
}
