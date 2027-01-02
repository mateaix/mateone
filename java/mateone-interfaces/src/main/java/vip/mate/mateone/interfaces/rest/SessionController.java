package vip.mate.mateone.interfaces.rest;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vip.mate.mateone.application.session.SessionApplicationService;
import vip.mate.mateone.application.session.SubagentApplicationService;
import vip.mate.mateone.domain.session.AgentHandoff;
import vip.mate.mateone.domain.session.SessionMessage;
import vip.mate.mateone.domain.session.SessionShare;
import vip.mate.mateone.domain.session.SubagentRun;
import vip.mate.mateone.domain.session.SubagentTranscriptEntry;
import vip.mate.mateone.domain.session.TaskTag;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/sessions")
public class SessionController {

    public record MarkHandledRequest(String expectedLastActivityAt) {
    }

    public record SnoozeRequest(String snoozedUntil) {
    }

    public record ArchiveRequest(boolean archived) {
    }

    public record RenameSessionRequest(String title) {
    }

    public record HandoffRequest(String targetHarness, String summaryText) {
    }

    public record CreateTagRequest(String name, String color) {
    }

    public record AttachTagRequest(String tagId) {
    }

    public record CreateShareRequest(String visibility, Long expiresAt) {
    }

    public record ExecuteTurnRequest(String prompt, String modelId, String providerId, Boolean skipUserAppend) {
    }

    private final SessionApplicationService sessionService;
    private final SubagentApplicationService subagentService;

    public SessionController(
            SessionApplicationService sessionService,
            SubagentApplicationService subagentService
    ) {
        this.sessionService = sessionService;
        this.subagentService = subagentService;
    }

    @GetMapping
    public ApiResponse<List<SessionApplicationService.SessionView>> listSessions() {
        return ApiResponse.ok(sessionService.listSessions(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<SessionApplicationService.SessionView> createSession(
            @RequestBody SessionApplicationService.CreateSessionCommand cmd
    ) {
        return ApiResponse.ok(sessionService.createSession(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/inbox")
    public ApiResponse<SessionApplicationService.InboxGroupedView> groupedInbox() {
        return ApiResponse.ok(sessionService.getGroupedInbox(AuthContext.requireAccountId()));
    }

    @GetMapping("/{id}")
    public ApiResponse<SessionApplicationService.SessionDetailView> detail(@PathVariable("id") String id) {
        return ApiResponse.ok(sessionService.getSessionDetail(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/{id}/messages")
    public ApiResponse<SessionMessage> appendMessage(
            @PathVariable("id") String id,
            @RequestBody SessionApplicationService.AppendMessageCommand cmd
    ) {
        return ApiResponse.ok(sessionService.appendMessage(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/{id}/turns")
    public ApiResponse<SessionApplicationService.ExecuteTurnResult> executeTurn(
            @PathVariable("id") String id,
            @RequestBody ExecuteTurnRequest req
    ) {
        return ApiResponse.ok(sessionService.executeTurnStream(
                AuthContext.requireAccountId(),
                id,
                req != null ? req.prompt() : null,
                req != null ? req.modelId() : null,
                req != null ? req.providerId() : null,
                req != null && Boolean.TRUE.equals(req.skipUserAppend()),
                null
        ));
    }

    @DeleteMapping("/{id}/messages")
    public ApiResponse<Map<String, Integer>> truncateMessages(
            @PathVariable("id") String id,
            @RequestParam("fromSeq") int fromSeq
    ) {
        int deleted = sessionService.truncateMessagesFrom(AuthContext.requireAccountId(), id, fromSeq);
        return ApiResponse.ok(Map.of("deleted", deleted, "fromSeq", fromSeq));
    }

    @PostMapping(value = "/{id}/turns/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter executeTurnStream(
            @PathVariable("id") String id,
            @RequestBody ExecuteTurnRequest req,
            jakarta.servlet.http.HttpServletResponse response
    ) {
        response.setHeader("Cache-Control", "no-cache, no-transform");
        response.setHeader("X-Accel-Buffering", "no");
        String accountId = AuthContext.requireAccountId();
        String prompt = req != null ? req.prompt() : null;
        String modelId = req != null ? req.modelId() : null;
        String providerId = req != null ? req.providerId() : null;
        boolean skipUserAppend = req != null && Boolean.TRUE.equals(req.skipUserAppend());
        SseEmitter emitter = new SseEmitter(120_000L);
        Thread.startVirtualThread(() -> {
            try {
                emitter.send(SseEmitter.event().name("start").data(Map.of("sessionId", id)));
                SessionApplicationService.ExecuteTurnResult result = sessionService.executeTurnStream(
                        accountId,
                        id,
                        prompt,
                        modelId,
                        providerId,
                        skipUserAppend,
                        delta -> {
                            try {
                                emitter.send(SseEmitter.event().name("delta").data(Map.of("delta", delta)));
                            } catch (Exception ignored) {
                                // client disconnected
                            }
                        }
                );
                emitter.send(SseEmitter.event().name("done").data(result));
                emitter.complete();
            } catch (Exception ex) {
                try {
                    emitter.send(SseEmitter.event().name("error").data(Map.of(
                            "message", ex.getMessage() != null ? ex.getMessage() : "Turn stream failed"
                    )));
                } catch (Exception ignored) {
                }
                emitter.completeWithError(ex);
            }
        });
        return emitter;
    }

    @GetMapping(value = "/{id}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamSession(@PathVariable("id") String id) {
        SessionApplicationService.SessionDetailView detail =
                sessionService.getSessionDetail(AuthContext.requireAccountId(), id);
        SseEmitter emitter = new SseEmitter(5_000L);
        try {
            emitter.send(SseEmitter.event().name("snapshot").data(detail));
            emitter.complete();
        } catch (Exception ex) {
            emitter.completeWithError(ex);
        }
        return emitter;
    }

    @PostMapping("/{id}/inbox-handled")
    public ApiResponse<SessionApplicationService.MarkHandledResult> markHandled(
            @PathVariable("id") String id,
            @RequestBody(required = false) MarkHandledRequest req
    ) {
        String expected = req != null ? req.expectedLastActivityAt() : null;
        return ApiResponse.ok(sessionService.markInboxHandled(AuthContext.requireAccountId(), id, expected));
    }

    @PostMapping("/{id}/snooze")
    public ApiResponse<SessionApplicationService.SessionView> snooze(
            @PathVariable("id") String id,
            @RequestBody(required = false) SnoozeRequest req
    ) {
        String until = req != null ? req.snoozedUntil() : null;
        return ApiResponse.ok(sessionService.snoozeSession(AuthContext.requireAccountId(), id, until));
    }

    @PostMapping("/{id}/archive")
    public ApiResponse<SessionApplicationService.SessionView> archive(
            @PathVariable("id") String id,
            @RequestBody ArchiveRequest req
    ) {
        return ApiResponse.ok(sessionService.archiveSession(AuthContext.requireAccountId(), id, req.archived()));
    }

    @PatchMapping("/{id}")
    public ApiResponse<SessionApplicationService.SessionView> renameSession(
            @PathVariable("id") String id,
            @RequestBody RenameSessionRequest req
    ) {
        return ApiResponse.ok(sessionService.renameSession(
                AuthContext.requireAccountId(),
                id,
                req != null ? req.title() : null
        ));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteSession(@PathVariable("id") String id) {
        sessionService.deleteSession(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/{id}/handoff")
    public ApiResponse<AgentHandoff> handoff(
            @PathVariable("id") String id,
            @RequestBody HandoffRequest req
    ) {
        return ApiResponse.ok(sessionService.handoffHarness(
                AuthContext.requireAccountId(), id, req.targetHarness(), req.summaryText()
        ));
    }

    @GetMapping("/{id}/handoffs")
    public ApiResponse<List<AgentHandoff>> listHandoffs(@PathVariable("id") String id) {
        return ApiResponse.ok(sessionService.listHandoffs(AuthContext.requireAccountId(), id));
    }

    @GetMapping("/search")
    public ApiResponse<List<SessionMessage>> searchMessages(
            @RequestParam("q") String query,
            @RequestParam(value = "limit", defaultValue = "25") int limit
    ) {
        return ApiResponse.ok(sessionService.searchMessages(AuthContext.requireAccountId(), query, limit));
    }

    @PostMapping("/tags")
    public ApiResponse<TaskTag> createTag(@RequestBody CreateTagRequest req) {
        return ApiResponse.ok(sessionService.createTag(AuthContext.requireAccountId(), req.name(), req.color()));
    }

    @GetMapping("/tags")
    public ApiResponse<List<TaskTag>> listTags() {
        return ApiResponse.ok(sessionService.listTags(AuthContext.requireAccountId()));
    }

    @PostMapping("/{id}/tags")
    public ApiResponse<List<TaskTag>> attachTag(
            @PathVariable("id") String id,
            @RequestBody AttachTagRequest req
    ) {
        return ApiResponse.ok(sessionService.attachTag(AuthContext.requireAccountId(), id, req.tagId()));
    }

    @GetMapping("/{id}/tags")
    public ApiResponse<List<TaskTag>> listSessionTags(@PathVariable("id") String id) {
        return ApiResponse.ok(sessionService.listSessionTags(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/{id}/shares")
    public ApiResponse<SessionShare> createShare(
            @PathVariable("id") String id,
            @RequestBody(required = false) CreateShareRequest req
    ) {
        String vis = req != null ? req.visibility() : "link";
        Long exp = req != null ? req.expiresAt() : null;
        return ApiResponse.ok(sessionService.createShareLink(AuthContext.requireAccountId(), id, vis, exp));
    }

    @PostMapping("/{id}/subagents")
    public ApiResponse<SubagentRun> startSubagentRun(
            @PathVariable("id") String id,
            @RequestBody SubagentApplicationService.StartSubagentRunCommand cmd
    ) {
        return ApiResponse.ok(subagentService.startRun(AuthContext.requireAccountId(), id, cmd));
    }

    @GetMapping("/{id}/subagents")
    public ApiResponse<List<SubagentRun>> listSubagentRuns(@PathVariable("id") String id) {
        return ApiResponse.ok(subagentService.listRuns(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/{id}/subagents/{runId}/transcript")
    public ApiResponse<SubagentTranscriptEntry> appendSubagentTranscript(
            @PathVariable("id") String id,
            @PathVariable("runId") String runId,
            @RequestBody SubagentApplicationService.AppendTranscriptCommand cmd
    ) {
        return ApiResponse.ok(subagentService.appendTranscript(AuthContext.requireAccountId(), id, runId, cmd));
    }

    @GetMapping("/{id}/subagents/{runId}/transcript")
    public ApiResponse<List<SubagentTranscriptEntry>> getSubagentTranscript(
            @PathVariable("id") String id,
            @PathVariable("runId") String runId
    ) {
        return ApiResponse.ok(subagentService.getTranscript(AuthContext.requireAccountId(), id, runId));
    }

    @PostMapping("/{id}/subagents/{runId}/complete")
    public ApiResponse<SubagentRun> completeSubagentRun(
            @PathVariable("id") String id,
            @PathVariable("runId") String runId,
            @RequestBody(required = false) SubagentApplicationService.CompleteSubagentRunCommand cmd
    ) {
        return ApiResponse.ok(subagentService.completeRun(AuthContext.requireAccountId(), id, runId, cmd));
    }
}
