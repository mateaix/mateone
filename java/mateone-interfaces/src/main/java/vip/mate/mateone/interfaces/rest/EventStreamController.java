package vip.mate.mateone.interfaces.rest;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;
import vip.mate.mateone.interfaces.web.EventBusService;

import java.util.List;

@RestController
@RequestMapping("/api/v1/events")
public class EventStreamController {

    public record PublishEventRequest(String topic, String payloadJson) {
    }

    private final EventBusService eventBus;

    public EventStreamController(EventBusService eventBus) {
        this.eventBus = eventBus;
    }

    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        return eventBus.subscribe(AuthContext.requireAccountId());
    }

    @PostMapping("/publish")
    public ApiResponse<EventBusService.RealtimeEvent> publish(@RequestBody PublishEventRequest req) {
        String topic = req == null ? "system" : req.topic();
        String payload = req == null ? "{}" : req.payloadJson();
        return ApiResponse.ok(eventBus.publish(AuthContext.requireAccountId(), topic, payload));
    }

    @GetMapping("/recent")
    public ApiResponse<List<EventBusService.RealtimeEvent>> recent(
            @RequestParam(value = "limit", defaultValue = "20") int limit
    ) {
        return ApiResponse.ok(eventBus.recentEvents(AuthContext.requireAccountId(), limit));
    }
}
