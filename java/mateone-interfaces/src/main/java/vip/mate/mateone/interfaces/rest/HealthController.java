package vip.mate.mateone.interfaces.rest;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.port.AgentHarnessPort;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.infrastructure.config.MateOneProperties;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.LocaleContext;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/health")
public class HealthController {

    private final JdbcTemplate jdbcTemplate;
    private final MateOneProperties properties;
    private final LlmBridgePort llmBridge;
    private final AgentHarnessPort harnessPort;

    public HealthController(
            JdbcTemplate jdbcTemplate,
            MateOneProperties properties,
            LlmBridgePort llmBridge,
            AgentHarnessPort harnessPort
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.properties = properties;
        this.llmBridge = llmBridge;
        this.harnessPort = harnessPort;
    }

    @GetMapping
    public ApiResponse<Map<String, Object>> health() {
        Integer dbCheck = jdbcTemplate.queryForObject("SELECT 1", Integer.class);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("service", "mateone-control-plane");
        body.put("version", "0.1.0-SNAPSHOT");
        body.put("stack", "Spring Boot 4.2 + Spring AI 2.1 + AgentScope 2.0.3 + MyBatis-Plus 4");
        body.put("deploymentMode", properties.getDeployment().getMode());
        body.put("corsEnabled", true);
        body.put("locale", LocaleContext.get().code());
        body.put("database", dbCheck != null && dbCheck == 1 ? "up" : "down");
        body.put("rustBridgeHealthy", llmBridge.isHealthy());
        body.put("harnesses", harnessPort.listAvailableHarnesses());
        body.put("rustEndpoints", Map.of(
                "bridge", properties.getRust().getBridgeUrl(),
                "runtime", properties.getRust().getRuntimeUrl(),
                "relay", properties.getRust().getRelayUrl(),
                "mcp", properties.getRust().getMcpUrl()
        ));
        body.put("serverTime", System.currentTimeMillis());
        return ApiResponse.ok(body);
    }
}
