package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.session.SessionApplicationService;
import vip.mate.mateone.domain.session.SessionMessage;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

@RestController
@RequestMapping("/api/v1/sessions")
public class SessionController {

    public record MarkHandledRequest(String expectedLastActivityAt) {
    }

    public record SnoozeRequest(String snoozedUntil) {
    }

    public record ArchiveRequest(boolean archived) {
    }

    private final SessionApplicationService sessionService;

    public SessionController(SessionApplicationService sessionService) {
        this.sessionService = sessionService;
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

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteSession(@PathVariable("id") String id) {
        sessionService.deleteSession(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }
}
