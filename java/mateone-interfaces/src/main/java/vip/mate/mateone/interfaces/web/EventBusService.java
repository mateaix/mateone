package vip.mate.mateone.interfaces.web;

import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Deque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@Service
public class EventBusService {

    public record RealtimeEvent(
            String id,
            String accountId,
            String topic,
            String payloadJson,
            long timestamp
    ) {
    }

    private static final int MAX_RECENT_PER_ACCOUNT = 100;

    private final ConcurrentHashMap<String, CopyOnWriteArrayList<SseEmitter>> emitters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Deque<RealtimeEvent>> recent = new ConcurrentHashMap<>();

    public SseEmitter subscribe(String accountId) {
        SseEmitter emitter = new SseEmitter(0L);
        emitters.computeIfAbsent(accountId, ignored -> new CopyOnWriteArrayList<>()).add(emitter);
        emitter.onCompletion(() -> removeEmitter(accountId, emitter));
        emitter.onTimeout(() -> removeEmitter(accountId, emitter));
        emitter.onError(ex -> removeEmitter(accountId, emitter));
        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data("{\"status\":\"connected\"}"));
        } catch (IOException ignored) {
            removeEmitter(accountId, emitter);
        }
        return emitter;
    }

    public RealtimeEvent publish(String accountId, String topic, String payloadJson) {
        RealtimeEvent event = new RealtimeEvent(
                "evt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                accountId,
                topic == null || topic.isBlank() ? "system" : topic.trim(),
                payloadJson == null || payloadJson.isBlank() ? "{}" : payloadJson,
                Instant.now().toEpochMilli()
        );

        Deque<RealtimeEvent> deque = recent.computeIfAbsent(accountId, ignored -> new ArrayDeque<>());
        synchronized (deque) {
            deque.addLast(event);
            while (deque.size() > MAX_RECENT_PER_ACCOUNT) {
                deque.removeFirst();
            }
        }

        CopyOnWriteArrayList<SseEmitter> list = emitters.get(accountId);
        if (list != null) {
            for (SseEmitter emitter : list) {
                try {
                    emitter.send(SseEmitter.event()
                            .id(event.id())
                            .name(event.topic())
                            .data(event, MediaType.APPLICATION_JSON));
                } catch (IOException | IllegalStateException ex) {
                    removeEmitter(accountId, emitter);
                }
            }
        }
        return event;
    }

    public void publishToAccounts(Collection<String> accountIds, String topic, String payloadJson) {
        if (accountIds == null || accountIds.isEmpty()) {
            return;
        }
        Set<String> unique = new LinkedHashSet<>();
        for (String id : accountIds) {
            if (id != null && !id.isBlank()) {
                unique.add(id.trim());
            }
        }
        for (String accountId : unique) {
            publish(accountId, topic, payloadJson);
        }
    }

    public void publishToAllConnected(String topic, String payloadJson) {
        publishToAllConnectedIncluding(null, topic, payloadJson);
    }

    public void publishToAllConnectedIncluding(String extraAccountId, String topic, String payloadJson) {
        Set<String> targets = new LinkedHashSet<>(emitters.keySet());
        if (extraAccountId != null && !extraAccountId.isBlank()) {
            targets.add(extraAccountId.trim());
        }
        publishToAccounts(targets, topic, payloadJson);
    }

    public List<RealtimeEvent> recentEvents(String accountId, int limit) {
        Deque<RealtimeEvent> deque = recent.get(accountId);
        if (deque == null) {
            return List.of();
        }
        synchronized (deque) {
            List<RealtimeEvent> all = new ArrayList<>(deque);
            int cap = Math.max(1, limit);
            if (all.size() <= cap) {
                return all;
            }
            return all.subList(all.size() - cap, all.size());
        }
    }

    private void removeEmitter(String accountId, SseEmitter emitter) {
        CopyOnWriteArrayList<SseEmitter> list = emitters.get(accountId);
        if (list != null) {
            list.remove(emitter);
        }
    }
}
