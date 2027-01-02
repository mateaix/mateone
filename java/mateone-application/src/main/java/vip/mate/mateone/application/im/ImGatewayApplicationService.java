package vip.mate.mateone.application.im;

import vip.mate.mateone.application.port.ImTransportPort;
import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.im.ImAccountDefaults;
import vip.mate.mateone.domain.im.ImBinding;
import vip.mate.mateone.domain.im.ImGatewayRepository;
import vip.mate.mateone.domain.im.ImMessage;
import vip.mate.mateone.domain.im.ImMessageChunker;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

public class ImGatewayApplicationService {

    public static final List<String> SUPPORTED_PLATFORMS = List.of(
            "feishu", "dingtalk", "wecom", "wechat", "slack", "telegram", "discord", "imessage"
    );

    private static final Set<String> PLATFORM_SET = Set.copyOf(SUPPORTED_PLATFORMS);

    public record CreateBindingCommand(
            String platform,
            String externalChannelId,
            String sessionId,
            String botId,
            String credentials,
            Boolean enabled
    ) {
    }

    public record InboundMessageCommand(
            String externalMessageId,
            String senderId,
            String contentText,
            String attachmentsJson,
            String syncCursor,
            String rawPayloadJson
    ) {
    }

    public record OutboundMessageCommand(
            String contentText,
            String attachmentsJson,
            Integer maxChunkChars
    ) {
    }

    public record ImBindingView(
            String id,
            String accountId,
            String platform,
            String externalChannelId,
            String sessionId,
            String botId,
            String credentialsMasked,
            String syncCursor,
            boolean enabled,
            long createdAt,
            long updatedAt
    ) {
        public static ImBindingView from(ImBinding b) {
            return new ImBindingView(
                    b.id(), b.accountId(), b.platform(), b.externalChannelId(),
                    b.sessionId(), b.botId(),
                    b.credentialsEncrypted() == null || b.credentialsEncrypted().isBlank() ? "" : "********",
                    b.syncCursor(), b.enabled(), b.createdAt(), b.updatedAt()
            );
        }
    }

    public record PlatformDescriptor(
            String platform,
            int maxMessageChars,
            boolean adapterRegistered
    ) {
    }

    public record ImDefaultsView(
            String defaultBotId,
            String defaultWorkingDir,
            String groupPolicy,
            boolean autoChunk
    ) {
        public static ImDefaultsView from(ImAccountDefaults d) {
            return new ImDefaultsView(
                    d.defaultBotId(),
                    d.defaultWorkingDir(),
                    d.groupPolicy() != null && !d.groupPolicy().isBlank() ? d.groupPolicy() : "mention_only",
                    d.autoChunk()
            );
        }
    }

    public record UpdateImDefaultsCommand(
            String defaultBotId,
            String defaultWorkingDir,
            String groupPolicy,
            Boolean autoChunk
    ) {
    }

    public record ChannelNotificationReceipt(
            boolean delivered,
            String status,
            String bindingId,
            String detail
    ) {
    }

    private final ImGatewayRepository imRepo;
    private final SecretVaultPort secretVault;
    private final Map<String, ImTransportPort> transportsByPlatform;

    public ImGatewayApplicationService(
            ImGatewayRepository imRepo,
            SecretVaultPort secretVault,
            List<ImTransportPort> transports
    ) {
        this.imRepo = imRepo;
        this.secretVault = secretVault;
        this.transportsByPlatform = transports == null
                ? Map.of()
                : transports.stream().collect(Collectors.toMap(
                t -> t.platform().toLowerCase(Locale.ROOT),
                t -> t,
                (a, b) -> a
        ));
    }

    public List<PlatformDescriptor> listPlatforms() {
        return SUPPORTED_PLATFORMS.stream()
                .map(p -> {
                    ImTransportPort port = transportsByPlatform.get(p);
                    int cap = port != null ? port.maxMessageChars() : ImMessageChunker.defaultMaxCharsForPlatform(p);
                    return new PlatformDescriptor(p, cap, port != null);
                })
                .toList();
    }

    public ImDefaultsView getDefaults(String accountId) {
        ImAccountDefaults defaults = imRepo.findDefaultsByAccountId(accountId)
                .orElseGet(() -> ImAccountDefaults.defaultFor(accountId, Instant.now().toEpochMilli()));
        return ImDefaultsView.from(defaults);
    }

    public ImDefaultsView updateDefaults(String accountId, UpdateImDefaultsCommand cmd) {
        long now = Instant.now().toEpochMilli();
        ImAccountDefaults current = imRepo.findDefaultsByAccountId(accountId)
                .orElseGet(() -> ImAccountDefaults.defaultFor(accountId, now));
        if (cmd == null) {
            return ImDefaultsView.from(current);
        }
        String botId = (cmd.defaultBotId() == null || cmd.defaultBotId().isBlank()) ? null : cmd.defaultBotId().trim();
        String workingDir = (cmd.defaultWorkingDir() == null || cmd.defaultWorkingDir().isBlank()) ? null : cmd.defaultWorkingDir().trim();
        String policy = (cmd.groupPolicy() == null || cmd.groupPolicy().isBlank())
                ? current.groupPolicy()
                : cmd.groupPolicy().trim();
        boolean autoChunk = cmd.autoChunk() != null ? cmd.autoChunk() : current.autoChunk();
        ImAccountDefaults saved = imRepo.saveDefaults(new ImAccountDefaults(
                accountId, botId, workingDir, policy, autoChunk, now
        ));
        return ImDefaultsView.from(saved);
    }

    public ImBindingView createBinding(String accountId, CreateBindingCommand cmd) {
        if (cmd == null || cmd.platform() == null || cmd.platform().isBlank()
                || cmd.externalChannelId() == null || cmd.externalChannelId().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.fields_required",
                    "platform and externalChannelId are required");
        }
        String platform = cmd.platform().trim().toLowerCase(Locale.ROOT);
        if (!PLATFORM_SET.contains(platform)) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.platform_unsupported",
                    Map.of("platform", String.valueOf(cmd.platform())),
                    "Unsupported IM platform: " + cmd.platform());
        }
        String channelId = cmd.externalChannelId().trim();
        imRepo.findBindingByAccountPlatformChannel(accountId, platform, channelId)
                .ifPresent(existing -> {
                    throw new DomainException(
                            ErrorCode.CONFLICT,
                            "error.im.channel_already_bound",
                            Map.of("platform", platform, "channel", channelId),
                            "Channel already bound for platform=" + platform + " channel=" + channelId
                    );
                });

        String encrypted = (cmd.credentials() == null || cmd.credentials().isBlank())
                ? null
                : secretVault.encrypt(cmd.credentials().trim());
        long now = Instant.now().toEpochMilli();
        boolean enabled = cmd.enabled() == null || cmd.enabled();
        ImBinding saved = imRepo.saveBinding(new ImBinding(
                "imb_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                accountId,
                platform,
                channelId,
                cmd.sessionId(),
                cmd.botId(),
                encrypted,
                null,
                enabled,
                now,
                now
        ));
        return ImBindingView.from(saved);
    }

    public List<ImBindingView> listBindings(String accountId, String platform) {
        return imRepo.findBindingsByAccountId(accountId, platform).stream()
                .map(ImBindingView::from)
                .toList();
    }

    public ImBindingView toggleBinding(String accountId, String bindingId, boolean enabled) {
        ImBinding existing = requireOwnedBinding(accountId, bindingId);
        ImBinding updated = imRepo.saveBinding(new ImBinding(
                existing.id(), existing.accountId(), existing.platform(), existing.externalChannelId(),
                existing.sessionId(), existing.botId(), existing.credentialsEncrypted(),
                existing.syncCursor(), enabled, existing.createdAt(), Instant.now().toEpochMilli()
        ));
        return ImBindingView.from(updated);
    }

    public void deleteBinding(String accountId, String bindingId) {
        requireOwnedBinding(accountId, bindingId);
        imRepo.deleteBindingByIdAndAccountId(bindingId, accountId);
    }

    public ImMessage ingestInboundMessage(String accountId, String bindingId, InboundMessageCommand cmd) {
        ImBinding binding = requireOwnedBinding(accountId, bindingId);
        if (!binding.enabled()) {
            throw new DomainException(
                    ErrorCode.CONFLICT,
                    "error.im.binding_disabled",
                    "IM binding is disabled");
        }
        if (cmd == null) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.inbound_payload_required",
                    "Inbound message payload is required");
        }

        String extMsgId = cmd.externalMessageId();
        String senderId = cmd.senderId();
        String contentText = cmd.contentText();
        String attachments = cmd.attachmentsJson();
        String nextCursor = cmd.syncCursor();

        if (cmd.rawPayloadJson() != null && !cmd.rawPayloadJson().isBlank()) {
            ImTransportPort adapter = transportsByPlatform.get(binding.platform());
            if (adapter != null) {
                ImTransportPort.InboundNormalizedMessage norm = adapter.normalizeWebhook(cmd.rawPayloadJson());
                if (extMsgId == null) extMsgId = norm.externalMessageId();
                if (senderId == null) senderId = norm.senderId();
                if (contentText == null) contentText = norm.contentText();
                if (attachments == null) attachments = norm.attachmentsJson();
                if (nextCursor == null) nextCursor = norm.nextSyncCursor();
            }
        }

        if (contentText == null || contentText.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.content_required",
                    "contentText is required");
        }

        long now = Instant.now().toEpochMilli();
        if (nextCursor != null && !nextCursor.isBlank()) {
            imRepo.saveBinding(new ImBinding(
                    binding.id(), binding.accountId(), binding.platform(), binding.externalChannelId(),
                    binding.sessionId(), binding.botId(), binding.credentialsEncrypted(),
                    nextCursor.trim(), binding.enabled(), binding.createdAt(), now
            ));
        }

        return imRepo.saveMessage(new ImMessage(
                "imm_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                binding.id(),
                "inbound",
                extMsgId,
                senderId,
                contentText,
                attachments,
                "received",
                now
        ));
    }

    public List<ImMessage> sendOutboundMessage(String accountId, String bindingId, OutboundMessageCommand cmd) {
        ImBinding binding = requireOwnedBinding(accountId, bindingId);
        if (!binding.enabled()) {
            throw new DomainException(
                    ErrorCode.CONFLICT,
                    "error.im.binding_disabled",
                    "IM binding is disabled");
        }
        if (cmd == null || cmd.contentText() == null || cmd.contentText().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.content_required",
                    "contentText is required");
        }
        ImTransportPort adapter = transportsByPlatform.get(binding.platform());
        String decryptedCreds = decryptCredentials(binding);
        int cap = (cmd.maxChunkChars() != null && cmd.maxChunkChars() >= 16)
                ? cmd.maxChunkChars()
                : (adapter != null ? adapter.maxMessageChars() : ImMessageChunker.defaultMaxCharsForPlatform(binding.platform()));
        List<String> chunks = ImMessageChunker.chunk(cmd.contentText(), cap);
        List<ImMessage> saved = new ArrayList<>(chunks.size());
        for (String chunk : chunks) {
            String status = "simulated";
            String extId = "out_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            String messageAttachmentsJson = cmd.attachmentsJson();
            boolean stopChunking = false;
            if (adapter != null) {
                ImTransportPort.OutboundDeliveryResult res =
                        adapter.sendMessage(binding, decryptedCreds, chunk, cmd.attachmentsJson());
                if (res.externalMessageId() != null && !res.externalMessageId().isBlank()) {
                    extId = res.externalMessageId();
                }
                if (res.status() != null && !res.status().isBlank()) {
                    status = res.status();
                }
                if (!res.delivered() && res.detailJson() != null && !res.detailJson().isBlank()) {
                    messageAttachmentsJson = res.detailJson();
                }
                stopChunking = isPermanentDeliveryFailure(res);
            }
            saved.add(imRepo.saveMessage(new ImMessage(
                    "imm_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                    binding.id(),
                    "outbound",
                    extId,
                    binding.botId(),
                    chunk,
                    messageAttachmentsJson,
                    status,
                    Instant.now().toEpochMilli()
            )));
            if (stopChunking) {
                break;
            }
        }
        return List.copyOf(saved);
    }

    private static boolean isPermanentDeliveryFailure(ImTransportPort.OutboundDeliveryResult res) {
        if (res == null || res.delivered()) {
            return false;
        }
        if ("permission_denied".equalsIgnoreCase(res.status())
                || "chat_permission_denied".equalsIgnoreCase(res.status())
                || "permanent_error".equalsIgnoreCase(res.status())) {
            return true;
        }
        String detail = res.detailJson();
        return detail != null && detail.contains("\"permanent\":true");
    }

    public ImTransportPort.ConnectionTestResult testBindingConnection(String accountId, String bindingId) {
        ImBinding binding = requireOwnedBinding(accountId, bindingId);
        ImTransportPort adapter = transportsByPlatform.get(binding.platform());
        if (adapter == null) {
            return new ImTransportPort.ConnectionTestResult(false, "unsupported", "No transport adapter registered");
        }
        return adapter.testConnection(binding, decryptCredentials(binding));
    }

    public ChannelNotificationReceipt dispatchNotificationForChannel(
            String accountId,
            String preferredPlatform,
            String messageText
    ) {
        if (accountId == null || accountId.isBlank()) {
            return new ChannelNotificationReceipt(false, "no_actor", null, "No authenticated actor");
        }
        String platform = (preferredPlatform == null || preferredPlatform.isBlank())
                ? "feishu"
                : preferredPlatform.trim().toLowerCase(Locale.ROOT);
        List<ImBinding> enabled = imRepo.findBindingsByAccountId(accountId, platform).stream()
                .filter(ImBinding::enabled)
                .toList();
        if (enabled.isEmpty()) {
            return new ChannelNotificationReceipt(
                    false,
                    "no_channel_binding",
                    null,
                    "No enabled " + platform + " IM binding configured"
            );
        }
        ImBinding target = enabled.get(0);
        try {
            List<ImMessage> sent = sendOutboundMessage(
                    accountId,
                    target.id(),
                    new OutboundMessageCommand(messageText, null, null)
            );
            String status = sent.isEmpty() ? "simulated" : sent.get(sent.size() - 1).status();
            String lower = status == null ? "" : status.toLowerCase(Locale.ROOT);
            boolean delivered = !lower.contains("failed") && !lower.contains("denied");
            return new ChannelNotificationReceipt(delivered, status, target.id(), "Dispatched via " + platform);
        } catch (Exception ex) {
            return new ChannelNotificationReceipt(false, "dispatch_failed", target.id(), ex.getMessage());
        }
    }

    private String decryptCredentials(ImBinding binding) {
        if (binding.credentialsEncrypted() == null || binding.credentialsEncrypted().isBlank()) {
            return "";
        }
        return secretVault.decrypt(binding.credentialsEncrypted());
    }

    public List<ImMessage> listMessages(String accountId, String bindingId) {
        requireOwnedBinding(accountId, bindingId);
        return imRepo.findMessagesByBindingId(bindingId);
    }

    private ImBinding requireOwnedBinding(String accountId, String bindingId) {
        return imRepo.findBindingByIdAndAccountId(bindingId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.im.binding_not_found",
                        "IM binding not found"));
    }
}
