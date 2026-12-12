package vip.mate.mateone.application.session;

import vip.mate.mateone.domain.session.AgentSession;
import vip.mate.mateone.domain.session.AgentSessionRepository;
import vip.mate.mateone.domain.session.LiveTaskPriority;
import vip.mate.mateone.domain.session.SessionMessage;
import vip.mate.mateone.domain.session.SessionMessageRepository;
import vip.mate.mateone.domain.session.TaskInboxSection;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

public class SessionApplicationService {

    public record CreateSessionCommand(
            String title,
            String harnessKind,
            String modelId,
            String providerId,
            String workingDir,
            String projectDir,
            String worktreePath,
            String source,
            String companionBotId,
            boolean imInboxBound
    ) {
    }

    public record AppendMessageCommand(
            String role,
            String harnessKind,
            String senderId,
            String senderName,
            String contentText,
            String blocksJson,
            String toolCallsJson,
            String usageJson
    ) {
    }

    public record SessionView(
            AgentSession session,
            String inboxSection,
            int priorityRank
    ) {
    }

    public record InboxGroupedView(
            List<SessionView> inbox,
            List<SessionView> working,
            List<SessionView> snoozed,
            List<SessionView> archived
    ) {
    }

    public record SessionDetailView(
            SessionView session,
            List<SessionMessage> messages
    ) {
    }

    public record MarkHandledResult(
            boolean applied,
            String reason,
            SessionView session
    ) {
    }

    private final AgentSessionRepository sessionRepo;
    private final SessionMessageRepository messageRepo;

    public SessionApplicationService(
            AgentSessionRepository sessionRepo,
            SessionMessageRepository messageRepo
    ) {
        this.sessionRepo = sessionRepo;
        this.messageRepo = messageRepo;
    }

    public SessionView createSession(String accountId, CreateSessionCommand cmd) {
        long now = Instant.now().toEpochMilli();
        String nowIso = Instant.ofEpochMilli(now).toString();
        String id = "sess_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String title = (cmd.title() == null || cmd.title().isBlank()) ? "New Task" : cmd.title().trim();
        String harness = (cmd.harnessKind() == null || cmd.harnessKind().isBlank()) ? "claude-code" : cmd.harnessKind().trim();
        String source = (cmd.source() == null || cmd.source().isBlank()) ? "desktop" : cmd.source().trim();

        AgentSession session = new AgentSession(
                id,
                accountId,
                null,
                title,
                harness,
                cmd.modelId(),
                cmd.providerId(),
                cmd.workingDir(),
                cmd.projectDir(),
                cmd.worktreePath(),
                "active",
                source,
                cmd.companionBotId(),
                null,
                null,
                null,
                nowIso,
                nowIso,
                null,
                cmd.imInboxBound(),
                false,
                false,
                false,
                false,
                false,
                false,
                null,
                0L,
                200_000L,
                "{}",
                now,
                now
        );
        sessionRepo.save(session);
        return toView(session, now);
    }

    public InboxGroupedView getGroupedInbox(String accountId) {
        long now = Instant.now().toEpochMilli();
        List<AgentSession> all = sessionRepo.findByAccountId(accountId);
        List<SessionView> inbox = new ArrayList<>();
        List<SessionView> working = new ArrayList<>();
        List<SessionView> snoozed = new ArrayList<>();
        List<SessionView> archived = new ArrayList<>();

        for (AgentSession s : all) {
            TaskInboxSection sec = s.resolveInboxSection(now);
            SessionView view = toView(s, now);
            if (sec == null || sec == TaskInboxSection.INBOX) {
                inbox.add(view);
            } else if (sec == TaskInboxSection.WORKING) {
                working.add(view);
            } else if (sec == TaskInboxSection.SNOOZED) {
                snoozed.add(view);
            } else {
                archived.add(view);
            }
        }

        Comparator<SessionView> byPriorityThenRecent = Comparator
                .comparingInt(SessionView::priorityRank)
                .thenComparing(Comparator.comparingLong((SessionView v) -> v.session().updatedAt()).reversed());
        inbox.sort(byPriorityThenRecent);
        working.sort(byPriorityThenRecent);
        snoozed.sort(byPriorityThenRecent);
        archived.sort(Comparator.comparingLong((SessionView v) -> v.session().updatedAt()).reversed());

        return new InboxGroupedView(inbox, working, snoozed, archived);
    }

    public SessionDetailView getSessionDetail(String accountId, String sessionId) {
        AgentSession session = requireOwned(accountId, sessionId);
        List<SessionMessage> msgs = messageRepo.findBySessionId(sessionId);
        return new SessionDetailView(toView(session, Instant.now().toEpochMilli()), msgs);
    }

    public SessionMessage appendMessage(String accountId, String sessionId, AppendMessageCommand cmd) {
        AgentSession session = requireOwned(accountId, sessionId);
        if (cmd.role() == null || cmd.role().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "Message role is required");
        }
        long now = Instant.now().toEpochMilli();
        String nowIso = Instant.ofEpochMilli(now).toString();
        int seq = messageRepo.nextSequenceForSession(sessionId);

        SessionMessage msg = new SessionMessage(
                "msg_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                sessionId,
                seq,
                cmd.role().trim(),
                cmd.harnessKind() != null ? cmd.harnessKind() : session.harnessKind(),
                cmd.senderId(),
                cmd.senderName(),
                cmd.contentText(),
                cmd.blocksJson(),
                cmd.toolCallsJson(),
                cmd.usageJson(),
                null,
                now
        );
        messageRepo.save(msg);

        boolean isUser = "user".equalsIgnoreCase(cmd.role().trim());
        boolean isAssistant = "assistant".equalsIgnoreCase(cmd.role().trim());
        AgentSession updated = new AgentSession(
                session.id(), session.accountId(), session.deviceId(), session.title(),
                session.harnessKind(), session.modelId(), session.providerId(),
                session.workingDir(), session.projectDir(), session.worktreePath(),
                session.status(), session.source(), session.companionBotId(),
                session.pinnedAt(), session.snoozedUntil(), session.snoozedAt(),
                isUser ? nowIso : session.userSendAt(),
                nowIso,
                session.inboxHandledAt(),
                session.imInboxBound(),
                session.waitingForInput(),
                isAssistant || session.unread(),
                session.running(),
                session.quietRun(),
                session.following(),
                session.projectMuted(),
                session.turnInboxPolicy(),
                session.contextWindowUsed(),
                session.contextWindowLimit(),
                session.metadataJson(),
                session.createdAt(),
                now
        );
        sessionRepo.save(updated);
        return msg;
    }

    /**
     * Cindy-parity atomic conditional inbox completion: refuses to mark handled if a newer
     * message arrived after `expectedLastActivityAt`.
     */
    public MarkHandledResult markInboxHandled(String accountId, String sessionId, String expectedLastActivityAt) {
        AgentSession current = requireOwned(accountId, sessionId);
        long now = Instant.now().toEpochMilli();
        String handledIso = Instant.ofEpochMilli(now).toString();
        String expected = (expectedLastActivityAt == null || expectedLastActivityAt.isBlank())
                ? current.lastActivityAt()
                : expectedLastActivityAt.trim();

        boolean applied = sessionRepo.markInboxHandledConditionally(
                sessionId, accountId, expected, handledIso, now
        );
        AgentSession latest = requireOwned(accountId, sessionId);
        return new MarkHandledResult(
                applied,
                applied ? "handled" : "stale_last_activity_at",
                toView(latest, now)
        );
    }

    public SessionView snoozeSession(String accountId, String sessionId, String snoozedUntilIso) {
        AgentSession s = requireOwned(accountId, sessionId);
        long now = Instant.now().toEpochMilli();
        String nowIso = Instant.ofEpochMilli(now).toString();
        String until = (snoozedUntilIso == null || snoozedUntilIso.isBlank())
                ? LiveTaskPriority.INDEFINITE_SNOOZE_UNTIL
                : snoozedUntilIso.trim();

        AgentSession updated = new AgentSession(
                s.id(), s.accountId(), s.deviceId(), s.title(), s.harnessKind(),
                s.modelId(), s.providerId(), s.workingDir(), s.projectDir(), s.worktreePath(),
                s.status(), s.source(), s.companionBotId(), s.pinnedAt(),
                until, nowIso, s.userSendAt(), s.lastActivityAt(), s.inboxHandledAt(),
                s.imInboxBound(), s.waitingForInput(), s.unread(), s.running(),
                s.quietRun(), s.following(), s.projectMuted(), s.turnInboxPolicy(),
                s.contextWindowUsed(), s.contextWindowLimit(), s.metadataJson(),
                s.createdAt(), now
        );
        sessionRepo.save(updated);
        return toView(updated, now);
    }

    public SessionView archiveSession(String accountId, String sessionId, boolean archived) {
        AgentSession s = requireOwned(accountId, sessionId);
        long now = Instant.now().toEpochMilli();
        AgentSession updated = new AgentSession(
                s.id(), s.accountId(), s.deviceId(), s.title(), s.harnessKind(),
                s.modelId(), s.providerId(), s.workingDir(), s.projectDir(), s.worktreePath(),
                archived ? "archived" : "active",
                s.source(), s.companionBotId(), s.pinnedAt(),
                s.snoozedUntil(), s.snoozedAt(), s.userSendAt(), s.lastActivityAt(), s.inboxHandledAt(),
                s.imInboxBound(), s.waitingForInput(), s.unread(), s.running(),
                s.quietRun(), s.following(), s.projectMuted(), s.turnInboxPolicy(),
                s.contextWindowUsed(), s.contextWindowLimit(), s.metadataJson(),
                s.createdAt(), now
        );
        sessionRepo.save(updated);
        return toView(updated, now);
    }

    public void deleteSession(String accountId, String sessionId) {
        sessionRepo.deleteByIdAndAccountId(sessionId, accountId);
    }

    private AgentSession requireOwned(String accountId, String sessionId) {
        return sessionRepo.findByIdAndAccountId(sessionId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.not_found", "Session not found"));
    }

    private static SessionView toView(AgentSession s, long nowMs) {
        TaskInboxSection sec = s.resolveInboxSection(nowMs);
        return new SessionView(
                s,
                sec != null ? sec.name().toLowerCase() : "hidden",
                s.priorityRank()
        );
    }
}
