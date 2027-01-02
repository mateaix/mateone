package vip.mate.mateone.application.session;

import vip.mate.mateone.application.modelaccess.SaasBillingApplicationService;
import vip.mate.mateone.application.port.AgentHarnessPort;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.modelaccess.CustomProvider;
import vip.mate.mateone.domain.modelaccess.CustomProviderRepository;
import vip.mate.mateone.domain.session.AgentHandoff;
import vip.mate.mateone.domain.session.AgentHandoffRepository;
import vip.mate.mateone.domain.session.AgentSession;
import vip.mate.mateone.domain.session.AgentSessionRepository;
import vip.mate.mateone.domain.session.LiveTaskPriority;
import vip.mate.mateone.domain.session.SessionMessage;
import vip.mate.mateone.domain.session.SessionMessageRepository;
import vip.mate.mateone.domain.session.SessionShare;
import vip.mate.mateone.domain.session.SessionShareRepository;
import vip.mate.mateone.domain.session.TaskInboxSection;
import vip.mate.mateone.domain.session.TaskTag;
import vip.mate.mateone.domain.session.TaskTagRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.shared.I18nCatalog;
import vip.mate.mateone.domain.shared.LocaleHolder;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class SessionApplicationService {

    private static final Pattern ATTACHED_IMAGE_PATTERN =
            Pattern.compile("<attached-image\\b([^>]*)>[\\s\\S]*?</attached-image>\\s*", Pattern.CASE_INSENSITIVE);
    private static final Pattern IMAGE_NAME_ATTR_PATTERN =
            Pattern.compile("(?:^|\\s)name=\"([^\"]*)\"");

    static String stripAttachedImageDataUrls(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        Matcher m = ATTACHED_IMAGE_PATTERN.matcher(raw);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            Matcher nm = IMAGE_NAME_ATTR_PATTERN.matcher(m.group(1));
            String name = nm.find() ? nm.group(1) : "image";
            m.appendReplacement(sb, Matcher.quoteReplacement("[attached image: " + name + "]\n"));
        }
        m.appendTail(sb);
        return sb.toString().trim();
    }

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
            Boolean imInboxBound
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

    public record PublicShareView(
            SessionShare share,
            String title,
            String harnessKind,
            List<SessionMessage> messages
    ) {
    }

    public record ExecuteTurnResult(
            SessionMessage userMessage,
            SessionMessage assistantMessage,
            AgentHarnessPort.TurnExecutionResult execution
    ) {
    }

    private final AgentSessionRepository sessionRepo;
    private final SessionMessageRepository messageRepo;
    private final AgentHandoffRepository handoffRepo;
    private final TaskTagRepository tagRepo;
    private final SessionShareRepository shareRepo;
    private final AgentHarnessPort harnessPort;
    private final CustomProviderRepository providerRepo;
    private final SecretVaultPort secretVault;
    private final LlmBridgePort llmBridge;
    private final SaasBillingApplicationService saasBilling;

    public SessionApplicationService(
            AgentSessionRepository sessionRepo,
            SessionMessageRepository messageRepo,
            AgentHandoffRepository handoffRepo,
            TaskTagRepository tagRepo,
            SessionShareRepository shareRepo,
            AgentHarnessPort harnessPort
    ) {
        this(sessionRepo, messageRepo, handoffRepo, tagRepo, shareRepo, harnessPort, null, null, null, null);
    }

    public SessionApplicationService(
            AgentSessionRepository sessionRepo,
            SessionMessageRepository messageRepo,
            AgentHandoffRepository handoffRepo,
            TaskTagRepository tagRepo,
            SessionShareRepository shareRepo,
            AgentHarnessPort harnessPort,
            CustomProviderRepository providerRepo,
            SecretVaultPort secretVault,
            LlmBridgePort llmBridge
    ) {
        this(sessionRepo, messageRepo, handoffRepo, tagRepo, shareRepo, harnessPort,
                providerRepo, secretVault, llmBridge, null);
    }

    public SessionApplicationService(
            AgentSessionRepository sessionRepo,
            SessionMessageRepository messageRepo,
            AgentHandoffRepository handoffRepo,
            TaskTagRepository tagRepo,
            SessionShareRepository shareRepo,
            AgentHarnessPort harnessPort,
            CustomProviderRepository providerRepo,
            SecretVaultPort secretVault,
            LlmBridgePort llmBridge,
            SaasBillingApplicationService saasBilling
    ) {
        this.sessionRepo = sessionRepo;
        this.messageRepo = messageRepo;
        this.handoffRepo = handoffRepo;
        this.tagRepo = tagRepo;
        this.shareRepo = shareRepo;
        this.harnessPort = harnessPort;
        this.providerRepo = providerRepo;
        this.secretVault = secretVault;
        this.llmBridge = llmBridge;
        this.saasBilling = saasBilling;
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
                Boolean.TRUE.equals(cmd.imInboxBound()),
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

    public List<SessionView> listSessions(String accountId) {
        long now = Instant.now().toEpochMilli();
        return sessionRepo.findByAccountId(accountId).stream()
                .map(s -> toView(s, now))
                .sorted(Comparator.comparingLong((SessionView v) -> v.session().updatedAt()).reversed())
                .toList();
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
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.session.role_required", "Message role is required");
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
     * Atomic conditional inbox completion: refuses to mark handled if a newer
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

    public ExecuteTurnResult executeTurn(String accountId, String sessionId, String prompt, String modelOverride) {
        return executeTurnStream(accountId, sessionId, prompt, modelOverride, null, null);
    }

    public ExecuteTurnResult executeTurn(
            String accountId,
            String sessionId,
            String prompt,
            String modelOverride,
            String providerIdOverride
    ) {
        return executeTurnStream(accountId, sessionId, prompt, modelOverride, providerIdOverride, null);
    }

    public int truncateMessagesFrom(String accountId, String sessionId, int fromSeq) {
        requireOwned(accountId, sessionId);
        if (fromSeq < 1) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.session.invalid_from_seq", "fromSeq must be >= 1");
        }
        return messageRepo.deleteBySessionIdAndSeqGreaterThanEqual(sessionId, fromSeq);
    }

    public ExecuteTurnResult executeTurnStream(
            String accountId,
            String sessionId,
            String prompt,
            String modelOverride,
            String providerIdOverride,
            Consumer<String> onDelta
    ) {
        return executeTurnStream(accountId, sessionId, prompt, modelOverride, providerIdOverride, false, onDelta);
    }

    public ExecuteTurnResult executeTurnStream(
            String accountId,
            String sessionId,
            String prompt,
            String modelOverride,
            String providerIdOverride,
            boolean skipUserAppend,
            Consumer<String> onDelta
    ) {
        AgentSession session = requireOwned(accountId, sessionId);
        if (prompt == null || prompt.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.session.prompt_required", "Turn prompt is required");
        }
        String trimmedPrompt = prompt.trim();
        String effectiveModel = (modelOverride != null && !modelOverride.isBlank())
                ? modelOverride.trim()
                : session.modelId();

        List<SessionMessage> allMessages = messageRepo.findBySessionId(sessionId);
        SessionMessage userMsg = null;
        List<SessionMessage> priorMessages = allMessages;
        if (skipUserAppend) {
            for (int i = allMessages.size() - 1; i >= 0; i--) {
                if ("user".equalsIgnoreCase(allMessages.get(i).role())) {
                    userMsg = allMessages.get(i);
                    priorMessages = allMessages.subList(0, i);
                    break;
                }
            }
        }
        if (userMsg == null) {
            userMsg = appendMessage(accountId, sessionId, new AppendMessageCommand(
                    "user", session.harnessKind(), accountId, "User", trimmedPrompt, null, null, null
            ));
        }

        AgentHarnessPort.TurnExecutionResult exec = null;
        boolean liveExecution = false;
        boolean cloudUnconfigured = false;
        String liveNote = null;
        SaasBillingApplicationService.DebitOutcome billingDebit = null;

        String desiredProviderId = (providerIdOverride != null && !providerIdOverride.isBlank())
                ? providerIdOverride.trim()
                : session.providerId();
        boolean isCloudProvider = SaasBillingApplicationService.CLOUD_PROVIDER_ID.equalsIgnoreCase(desiredProviderId)
                || "mateone-personal".equalsIgnoreCase(desiredProviderId);

        ResolvedUpstream upstream = resolveUpstreamTarget(accountId, session, providerIdOverride, effectiveModel);
        if (isCloudProvider && saasBilling != null) {
            saasBilling.requireSufficientBalance(accountId);
            if (upstream != null && !upstream.configured()) {
                cloudUnconfigured = true;
                liveNote = "Cloud model '" + upstream.modelId()
                        + "' has no upstream API key configured on Boot yet. Configure MATEONE_CLOUD_*_API_KEY or switch to a local model / CLI.";
                upstream = null;
            }
        }

        if (upstream != null && llmBridge != null) {
            List<LlmBridgePort.ChatMessage> history = buildChatHistory(priorMessages, trimmedPrompt);
            LlmBridgePort.ChatCompletionRequest chatReq = new LlmBridgePort.ChatCompletionRequest(
                    upstream.protocol(),
                    upstream.baseUrl(),
                    upstream.apiKey(),
                    upstream.upstreamModelId(),
                    history
            );
            LlmBridgePort.ChatCompletionResult chatRes = (onDelta != null)
                    ? llmBridge.streamChat(chatReq, onDelta)
                    : llmBridge.completeChat(chatReq);
            if (chatRes.live() && chatRes.content() != null && !chatRes.content().isBlank()) {
                liveExecution = true;
                exec = new AgentHarnessPort.TurnExecutionResult(
                        "turn_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                        session.harnessKind(),
                        chatRes.content(),
                        chatRes.inputTokens(),
                        chatRes.outputTokens(),
                        chatRes.engine()
                );
                if (upstream.cloudManaged() && saasBilling != null) {
                    billingDebit = saasBilling.recordCloudUsageAndDebit(
                            accountId,
                            upstream.modelId(),
                            session.harnessKind(),
                            chatRes.inputTokens(),
                            chatRes.outputTokens(),
                            upstream.inputCostPerMtokMicros(),
                            upstream.outputCostPerMtokMicros()
                    );
                }
            } else {
                liveNote = chatRes.errorMessage();
            }
        }

        if (exec == null) {
            if (cloudUnconfigured) {
                String modelLabel = (effectiveModel != null && !effectiveModel.isBlank())
                        ? effectiveModel
                        : "cloud-model";
                String guidanceText = I18nCatalog.translate(
                        LocaleHolder.get(),
                        "session.cloud_unconfigured",
                        Map.of("model", modelLabel)
                );
                exec = new AgentHarnessPort.TurnExecutionResult(
                        "turn_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                        session.harnessKind(),
                        guidanceText,
                        Math.max(1, trimmedPrompt.length() / 4),
                        Math.max(1, guidanceText.length() / 4),
                        "cloud-unconfigured"
                );
                if (onDelta != null) {
                    onDelta.accept(guidanceText);
                }
            } else if (liveNote != null && !liveNote.isBlank()) {
                String modelLabel = (effectiveModel != null && !effectiveModel.isBlank())
                        ? effectiveModel
                        : session.harnessKind();
                String errReply = "Upstream model request failed (" + modelLabel + "): " + liveNote;
                exec = new AgentHarnessPort.TurnExecutionResult(
                        "turn_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                        session.harnessKind(),
                        errReply,
                        Math.max(1, stripAttachedImageDataUrls(trimmedPrompt).length() / 4),
                        Math.max(1, errReply.length() / 4),
                        "upstream-error"
                );
                if (onDelta != null) {
                    onDelta.accept(errReply);
                }
            } else {
                exec = harnessPort.executeTurn(new AgentHarnessPort.TurnExecutionRequest(
                        sessionId,
                        session.harnessKind(),
                        effectiveModel,
                        stripAttachedImageDataUrls(trimmedPrompt),
                        session.workingDir()
                ));
                if (onDelta != null && exec.replyText() != null && !exec.replyText().isEmpty()) {
                    onDelta.accept(exec.replyText());
                }
            }
        }

        String noteJson = liveNote == null ? "" : ",\"fallbackReason\":\"" + escapeJson(liveNote) + "\"";
        String billingJson = billingDebit == null
                ? ""
                : ",\"costUsdMicros\":" + billingDebit.costUsdMicros()
                + ",\"balanceAfterMicros\":" + billingDebit.balanceAfterMicros()
                + ",\"billingSource\":\"" + SaasBillingApplicationService.CLOUD_PROVIDER_ID + "\"";
        String usageJson = "{\"inputTokens\":" + exec.inputTokens()
                + ",\"outputTokens\":" + exec.outputTokens()
                + ",\"engine\":\"" + escapeJson(exec.engine()) + "\""
                + ",\"live\":" + liveExecution
                + billingJson
                + noteJson + "}";
        SessionMessage assistantMsg = appendMessage(accountId, sessionId, new AppendMessageCommand(
                "assistant", session.harnessKind(), exec.harnessKind(), exec.engine(), exec.replyText(), null, null, usageJson
        ));

        return new ExecuteTurnResult(userMsg, assistantMsg, exec);
    }

    private record ResolvedUpstream(
            String protocol,
            String baseUrl,
            String apiKey,
            String modelId,
            String upstreamModelId,
            boolean cloudManaged,
            boolean configured,
            long inputCostPerMtokMicros,
            long outputCostPerMtokMicros
    ) {
    }

    private ResolvedUpstream resolveUpstreamTarget(
            String accountId,
            AgentSession session,
            String providerIdOverride,
            String effectiveModel
    ) {
        if (llmBridge == null) {
            return null;
        }
        String desiredProviderId = (providerIdOverride != null && !providerIdOverride.isBlank())
                ? providerIdOverride.trim()
                : session.providerId();

        if ((SaasBillingApplicationService.CLOUD_PROVIDER_ID.equalsIgnoreCase(desiredProviderId)
                || "mateone-personal".equalsIgnoreCase(desiredProviderId)) && saasBilling != null) {
            var managed = saasBilling.resolveManagedModelForInvocation(effectiveModel);
            String upstreamModelId = (managed.upstreamModelId() != null && !managed.upstreamModelId().isBlank())
                    ? managed.upstreamModelId()
                    : managed.modelId();
            return new ResolvedUpstream(
                    managed.protocolType(),
                    managed.baseUrl(),
                    managed.apiKey(),
                    managed.modelId(),
                    upstreamModelId,
                    true,
                    managed.configured(),
                    managed.inputCostPerMtokMicros(),
                    managed.outputCostPerMtokMicros()
            );
        }

        if (providerRepo != null && !"none".equalsIgnoreCase(desiredProviderId)) {
            CustomProvider chosen = null;
            if (desiredProviderId != null && !desiredProviderId.isBlank()) {
                chosen = providerRepo.findById(desiredProviderId)
                        .filter(p -> p.enabled() && (p.accountId().equals(accountId) || p.shareEnabled()))
                        .orElse(null);
            }
            if (chosen == null && (desiredProviderId == null || desiredProviderId.isBlank())) {
                chosen = providerRepo.findByAccountId(accountId).stream()
                        .filter(CustomProvider::enabled)
                        .findFirst()
                        .orElse(null);
            }
            if (chosen != null) {
                String apiKey = "";
                if (secretVault != null && chosen.apiKeyEncrypted() != null && !chosen.apiKeyEncrypted().isEmpty()) {
                    apiKey = secretVault.decrypt(chosen.apiKeyEncrypted());
                }
                String model = (effectiveModel != null && !effectiveModel.isBlank())
                        ? effectiveModel
                        : firstModelFromJson(chosen.modelsJson(), "gpt-4.1");
                return new ResolvedUpstream(chosen.protocolType(), chosen.baseUrl(), apiKey, model, model, false, true, 0L, 0L);
            }
        }

        if (isLocalOrDiscoveredProvider(desiredProviderId)) {
            LlmBridgePort.LocalDiscoveryReport local = llmBridge.discoverLocalModels();
            if (local != null && local.models() != null && !local.models().isEmpty()) {
                LlmBridgePort.DiscoveredLocalModel chosen =
                        selectDiscoveredLocalModel(local.models(), desiredProviderId, effectiveModel);
                if (chosen != null) {
                    String model = (effectiveModel != null && !effectiveModel.isBlank())
                            ? effectiveModel
                            : chosen.id();
                    String protocol = (chosen.nativeProtocol() != null && !chosen.nativeProtocol().isBlank())
                            ? chosen.nativeProtocol().trim()
                            : "openai-chat";
                    String baseUrl = chosen.baseUrl() != null ? chosen.baseUrl().trim().replaceAll("/+$", "") : "";
                    if (!baseUrl.isEmpty() && !baseUrl.endsWith("/v1")) {
                        baseUrl = baseUrl + "/v1";
                    }
                    String apiKey = "magpie".equalsIgnoreCase(chosen.runtime()) ? "mateone-magpie-local" : "";
                    return new ResolvedUpstream(protocol, baseUrl, apiKey, model, model, false, true, 0L, 0L);
                }
            }
        }
        return null;
    }

    public static boolean isLocalOrDiscoveredProvider(String desiredProviderId) {
        if (desiredProviderId == null || desiredProviderId.isBlank()) {
            return true;
        }
        String lower = desiredProviderId.trim().toLowerCase(java.util.Locale.ROOT);
        return "local-auto".equals(lower)
                || "magpie".equals(lower)
                || "ollama".equals(lower)
                || "lm-studio".equals(lower)
                || "llama-cpp".equals(lower);
    }

    public static LlmBridgePort.DiscoveredLocalModel selectDiscoveredLocalModel(
            List<LlmBridgePort.DiscoveredLocalModel> models,
            String desiredProviderId,
            String effectiveModel
    ) {
        if (models == null || models.isEmpty()) {
            return null;
        }
        String runtimeFilter = null;
        if (desiredProviderId != null && !desiredProviderId.isBlank()) {
            String lower = desiredProviderId.trim().toLowerCase(java.util.Locale.ROOT);
            if (!"local-auto".equals(lower)) {
                runtimeFilter = lower;
            }
        }
        List<LlmBridgePort.DiscoveredLocalModel> candidates = models;
        if (runtimeFilter != null) {
            final String rt = runtimeFilter;
            List<LlmBridgePort.DiscoveredLocalModel> byRuntime = models.stream()
                    .filter(m -> m.runtime() != null && m.runtime().equalsIgnoreCase(rt))
                    .toList();
            if (!byRuntime.isEmpty()) {
                candidates = byRuntime;
            }
        }
        if (effectiveModel != null && !effectiveModel.isBlank()) {
            String target = effectiveModel.trim();
            for (LlmBridgePort.DiscoveredLocalModel m : candidates) {
                if (m.id() != null && m.id().equalsIgnoreCase(target)) {
                    return m;
                }
            }
            for (LlmBridgePort.DiscoveredLocalModel m : models) {
                if (m.id() != null && m.id().equalsIgnoreCase(target)) {
                    return m;
                }
            }
        }
        return pickPreferredLocalChatModel(candidates);
    }

    private static LlmBridgePort.DiscoveredLocalModel pickPreferredLocalChatModel(
            List<LlmBridgePort.DiscoveredLocalModel> models
    ) {
        List<LlmBridgePort.DiscoveredLocalModel> chatCandidates = models.stream()
                .filter(m -> m.id() != null && !m.id().toLowerCase().contains("embed"))
                .toList();
        return chatCandidates.stream()
                .filter(m -> {
                    String lower = m.id().toLowerCase();
                    return lower.contains("gemma") || lower.contains("qwen") || lower.contains("llama");
                })
                .findFirst()
                .orElseGet(() -> chatCandidates.isEmpty() ? models.get(0) : chatCandidates.get(0));
    }

    private static List<LlmBridgePort.ChatMessage> buildChatHistory(List<SessionMessage> prior, String latestPrompt) {
        List<LlmBridgePort.ChatMessage> out = new ArrayList<>();
        if (prior != null && !prior.isEmpty()) {
            int start = Math.max(0, prior.size() - 16);
            for (int i = start; i < prior.size(); i++) {
                SessionMessage m = prior.get(i);
                if (m.contentText() != null && !m.contentText().isBlank()) {
                    String role = "assistant".equalsIgnoreCase(m.role()) ? "assistant" : "user";
                    String sanitized = stripAttachedImageDataUrls(m.contentText());
                    if (!sanitized.isBlank()) {
                        out.add(new LlmBridgePort.ChatMessage(role, sanitized));
                    }
                }
            }
        }
        out.add(new LlmBridgePort.ChatMessage("user", latestPrompt));
        return out;
    }

    private static String firstModelFromJson(String modelsJson, String fallback) {
        if (modelsJson == null || modelsJson.isBlank()) return fallback;
        int q1 = modelsJson.indexOf('"');
        if (q1 >= 0) {
            int q2 = modelsJson.indexOf('"', q1 + 1);
            if (q2 > q1 + 1) {
                return modelsJson.substring(q1 + 1, q2);
            }
        }
        return fallback;
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "");
    }

    public AgentHandoff handoffHarness(String accountId, String sessionId, String targetHarness, String summaryText) {
        AgentSession s = requireOwned(accountId, sessionId);
        if (targetHarness == null || targetHarness.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.session.harness_required", "targetHarness is required");
        }
        long now = Instant.now().toEpochMilli();
        String to = targetHarness.trim();
        String summary = (summaryText == null || summaryText.isBlank())
                ? "Cross-harness handoff from " + s.harnessKind() + " to " + to
                : summaryText.trim();

        AgentHandoff handoff = new AgentHandoff(
                "hof_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                sessionId,
                s.harnessKind(),
                to,
                summary,
                "{}",
                "completed",
                now
        );
        handoffRepo.save(handoff);

        AgentSession updated = new AgentSession(
                s.id(), s.accountId(), s.deviceId(), s.title(), to,
                s.modelId(), s.providerId(), s.workingDir(), s.projectDir(), s.worktreePath(),
                s.status(), s.source(), s.companionBotId(), s.pinnedAt(),
                s.snoozedUntil(), s.snoozedAt(), s.userSendAt(), s.lastActivityAt(), s.inboxHandledAt(),
                s.imInboxBound(), s.waitingForInput(), s.unread(), s.running(),
                s.quietRun(), s.following(), s.projectMuted(), s.turnInboxPolicy(),
                s.contextWindowUsed(), s.contextWindowLimit(), s.metadataJson(),
                s.createdAt(), now
        );
        sessionRepo.save(updated);
        return handoff;
    }

    public List<AgentHandoff> listHandoffs(String accountId, String sessionId) {
        requireOwned(accountId, sessionId);
        return handoffRepo.findBySessionId(sessionId);
    }

    public List<SessionMessage> searchMessages(String accountId, String query, int limit) {
        return messageRepo.searchByAccountAndText(accountId, query, limit);
    }

    public TaskTag createTag(String accountId, String name, String color) {
        if (name == null || name.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.session.tag_required", "Tag name is required");
        }
        String c = (color == null || color.isBlank()) ? "#3b82f6" : color.trim();
        TaskTag tag = new TaskTag(
                "tag_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                accountId,
                name.trim(),
                c,
                Instant.now().toEpochMilli()
        );
        return tagRepo.save(tag);
    }

    public List<TaskTag> listTags(String accountId) {
        return tagRepo.findByAccountId(accountId);
    }

    public List<TaskTag> attachTag(String accountId, String sessionId, String tagId) {
        requireOwned(accountId, sessionId);
        tagRepo.attachTagToSession(sessionId, tagId);
        return tagRepo.findBySessionId(sessionId);
    }

    public List<TaskTag> listSessionTags(String accountId, String sessionId) {
        requireOwned(accountId, sessionId);
        return tagRepo.findBySessionId(sessionId);
    }

    public SessionShare createShareLink(String accountId, String sessionId, String visibility, Long expiresAt) {
        requireOwned(accountId, sessionId);
        String vis = (visibility == null || visibility.isBlank()) ? "link" : visibility.trim();
        String token = "shr_" + UUID.randomUUID().toString().replace("-", "");
        SessionShare share = new SessionShare(
                "sh_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                sessionId,
                accountId,
                token,
                vis,
                expiresAt,
                Instant.now().toEpochMilli()
        );
        return shareRepo.save(share);
    }

    public PublicShareView resolvePublicShare(String shareToken) {
        SessionShare share = shareRepo.findByShareToken(shareToken)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.session.share_not_found", "Share link not found"));
        if (share.isExpired(Instant.now().toEpochMilli())) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.session.share_expired", "Share link has expired");
        }
        AgentSession session = sessionRepo.findByIdAndAccountId(share.sessionId(), share.ownerAccountId())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.session.not_found", Map.of("sessionId", share.sessionId()), "Shared session not found"));
        List<SessionMessage> msgs = messageRepo.findBySessionId(share.sessionId());
        return new PublicShareView(share, session.title(), session.harnessKind(), msgs);
    }

    public SessionView renameSession(String accountId, String sessionId, String newTitle) {
        AgentSession s = requireOwned(accountId, sessionId);
        if (newTitle == null || newTitle.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.session.title_blank", "Session title must not be blank");
        }
        String trimmed = newTitle.trim();
        if (trimmed.length() > 160) {
            trimmed = trimmed.substring(0, 160);
        }
        long now = Instant.now().toEpochMilli();
        AgentSession updated = new AgentSession(
                s.id(), s.accountId(), s.deviceId(), trimmed, s.harnessKind(),
                s.modelId(), s.providerId(), s.workingDir(), s.projectDir(), s.worktreePath(),
                s.status(), s.source(), s.companionBotId(), s.pinnedAt(),
                s.snoozedUntil(), s.snoozedAt(), s.userSendAt(), s.lastActivityAt(), s.inboxHandledAt(),
                s.imInboxBound(), s.waitingForInput(), s.unread(), s.running(),
                s.quietRun(), s.following(), s.projectMuted(), s.turnInboxPolicy(),
                s.contextWindowUsed(), s.contextWindowLimit(), markCustomTitleLocked(s.metadataJson()),
                s.createdAt(), now
        );
        AgentSession saved = sessionRepo.save(updated);
        return toView(saved, now);
    }

    private static String markCustomTitleLocked(String existingMetadataJson) {
        if (existingMetadataJson == null || existingMetadataJson.isBlank() || "{}".equals(existingMetadataJson.trim())) {
            return "{\"customTitleLocked\":true}";
        }
        String trimmed = existingMetadataJson.trim();
        if (trimmed.contains("\"customTitleLocked\"")) {
            return trimmed.replaceAll("\"customTitleLocked\"\\s*:\\s*(true|false)", "\"customTitleLocked\":true");
        }
        if (trimmed.endsWith("}") && trimmed.startsWith("{")) {
            String inner = trimmed.substring(1, trimmed.length() - 1).trim();
            if (inner.isEmpty()) {
                return "{\"customTitleLocked\":true}";
            }
            return "{" + inner + ",\"customTitleLocked\":true}";
        }
        return "{\"customTitleLocked\":true}";
    }

    private AgentSession requireOwned(String accountId, String sessionId) {
        return sessionRepo.findByIdAndAccountId(sessionId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.session.not_found", Map.of("sessionId", sessionId), "Session not found"));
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
