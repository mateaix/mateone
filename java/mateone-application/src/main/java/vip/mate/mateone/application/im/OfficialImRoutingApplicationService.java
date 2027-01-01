package vip.mate.mateone.application.im;

import vip.mate.mateone.application.notification.NotificationApplicationService;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.domain.harness.DeviceControlCommand;
import vip.mate.mateone.domain.harness.DeviceControlRepository;
import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.domain.im.ImChatPolicy;
import vip.mate.mateone.domain.im.ImCloudDispatch;
import vip.mate.mateone.domain.im.ImUserIdentityLink;
import vip.mate.mateone.domain.im.OfficialImRoutingRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.sharing.BotDeviceBinding;
import vip.mate.mateone.domain.sharing.CloudSharingRepository;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

public class OfficialImRoutingApplicationService {

    public static final Set<String> SUPPORTED_OFFICIAL_PLATFORMS = Set.of(
            "feishu", "dingtalk", "wecom", "wechat", "slack", "telegram", "discord", "imessage", "taptap"
    );

    private static final Set<String> VALID_CHAT_TYPES = Set.of("group", "dm");
    private static final Set<String> VALID_TRIGGER_MODES = Set.of("mention", "all", "owner_only");

    public record OfficialImPolicy(
            String webhookSecret,
            long commandTtlSeconds
    ) {
        public static OfficialImPolicy defaults() {
            return new OfficialImPolicy("mateone-dev-im-webhook-secret-change-prod", 300L);
        }

        public OfficialImPolicy {
            webhookSecret = isBlank(webhookSecret) ? "mateone-dev-im-webhook-secret-change-prod" : webhookSecret.trim();
            commandTtlSeconds = Math.max(30L, commandTtlSeconds);
        }
    }

    public record LinkIdentityCommand(
            String platform,
            String externalUserId,
            String externalDisplayName,
            String preferredDeviceId,
            Boolean enabled
    ) {
    }

    public record UpsertChatPolicyCommand(
            String platform,
            String externalChatId,
            String chatType,
            String triggerMode,
            String allowedSenderIds,
            Boolean allowLegacyMembers,
            Boolean topicModeEnabled,
            String botId,
            Boolean enabled
    ) {
    }

    public record OfficialWebhookCommand(
            String externalChatId,
            String externalMessageId,
            String externalSenderId,
            String promptText,
            String actionId,
            String actionPayloadJson,
            Boolean mentioned,
            Boolean legacyMember,
            String dispatchType
    ) {
    }

    public record WebhookDispatchResult(
            ImCloudDispatch dispatch,
            boolean deduplicated
    ) {
    }

    private final OfficialImRoutingRepository routingRepo;
    private final DeviceRepository deviceRepo;
    private final DeviceControlRepository deviceControlRepo;
    private final CloudSharingRepository sharingRepo;
    private final NotificationApplicationService notificationService;
    private final RealtimeEventPublisherPort eventPublisher;
    private final AuditApplicationService auditService;
    private final OfficialImPolicy policy;

    public OfficialImRoutingApplicationService(
            OfficialImRoutingRepository routingRepo,
            DeviceRepository deviceRepo,
            DeviceControlRepository deviceControlRepo,
            CloudSharingRepository sharingRepo,
            NotificationApplicationService notificationService,
            RealtimeEventPublisherPort eventPublisher,
            AuditApplicationService auditService,
            OfficialImPolicy policy
    ) {
        this.routingRepo = routingRepo;
        this.deviceRepo = deviceRepo;
        this.deviceControlRepo = deviceControlRepo;
        this.sharingRepo = sharingRepo;
        this.notificationService = notificationService;
        this.eventPublisher = eventPublisher;
        this.auditService = auditService;
        this.policy = policy != null ? policy : OfficialImPolicy.defaults();
    }

    public ImUserIdentityLink linkIdentity(String accountId, LinkIdentityCommand cmd) {
        if (cmd == null || isBlank(cmd.platform()) || isBlank(cmd.externalUserId())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.identity_invalid",
                    "platform and externalUserId are required"
            );
        }
        String platform = requirePlatform(cmd.platform());
        String externalUserId = cmd.externalUserId().trim();
        long now = Instant.now().toEpochMilli();

        Optional<ImUserIdentityLink> existingOpt = routingRepo.findIdentityLink(platform, externalUserId);
        if (existingOpt.isPresent()) {
            ImUserIdentityLink existing = existingOpt.get();
            if (!accountId.equals(existing.accountId())) {
                throw new DomainException(
                        ErrorCode.CONFLICT,
                        "error.im.identity_conflict",
                        "External IM identity is already linked to another account"
                );
            }
            return routingRepo.saveIdentityLink(new ImUserIdentityLink(
                    existing.id(),
                    accountId,
                    platform,
                    externalUserId,
                    trimToNull(cmd.externalDisplayName()),
                    trimToNull(cmd.preferredDeviceId()),
                    cmd.enabled() == null || cmd.enabled(),
                    existing.createdAt(),
                    now
            ));
        }

        String id = "iml_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return routingRepo.saveIdentityLink(new ImUserIdentityLink(
                id,
                accountId,
                platform,
                externalUserId,
                trimToNull(cmd.externalDisplayName()),
                trimToNull(cmd.preferredDeviceId()),
                cmd.enabled() == null || cmd.enabled(),
                now,
                now
        ));
    }

    public List<ImUserIdentityLink> listIdentityLinks(String accountId) {
        return routingRepo.findIdentityLinksByAccount(accountId);
    }

    public void unlinkIdentity(String accountId, String linkId) {
        ImUserIdentityLink link = routingRepo.findIdentityLinkById(linkId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Identity link not found"));
        if (!accountId.equals(link.accountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Access denied");
        }
        routingRepo.deleteIdentityLink(linkId);
    }

    public ImChatPolicy upsertChatPolicy(String accountId, String tenantId, UpsertChatPolicyCommand cmd) {
        if (cmd == null || isBlank(cmd.platform()) || isBlank(cmd.externalChatId())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.policy_invalid",
                    "platform and externalChatId are required"
            );
        }
        String platform = requirePlatform(cmd.platform());
        String externalChatId = cmd.externalChatId().trim();
        String chatType = isBlank(cmd.chatType()) ? "group" : cmd.chatType().trim().toLowerCase(Locale.ROOT);
        if (!VALID_CHAT_TYPES.contains(chatType)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.im.chat_type_invalid", "chatType must be group or dm");
        }
        String triggerMode = isBlank(cmd.triggerMode()) ? "mention" : cmd.triggerMode().trim().toLowerCase(Locale.ROOT);
        if (!VALID_TRIGGER_MODES.contains(triggerMode)) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.trigger_mode_invalid",
                    "triggerMode must be mention, all, or owner_only"
            );
        }
        String normalizedAllowed = normalizeCsv(cmd.allowedSenderIds());
        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();
        long now = Instant.now().toEpochMilli();

        Optional<ImChatPolicy> existingOpt = routingRepo.findChatPolicy(platform, externalChatId);
        if (existingOpt.isPresent()) {
            ImChatPolicy existing = existingOpt.get();
            if (!accountId.equals(existing.accountId())) {
                throw new DomainException(
                        ErrorCode.FORBIDDEN,
                        ErrorCode.FORBIDDEN.messageKey(),
                        "Chat policy belongs to another account"
                );
            }
            return routingRepo.saveChatPolicy(new ImChatPolicy(
                    existing.id(),
                    accountId,
                    effectiveTenant,
                    platform,
                    externalChatId,
                    chatType,
                    triggerMode,
                    normalizedAllowed,
                    cmd.allowLegacyMembers() == null || cmd.allowLegacyMembers(),
                    Boolean.TRUE.equals(cmd.topicModeEnabled()),
                    trimToNull(cmd.botId()),
                    cmd.enabled() == null || cmd.enabled(),
                    existing.createdAt(),
                    now
            ));
        }

        String id = "imp_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return routingRepo.saveChatPolicy(new ImChatPolicy(
                id,
                accountId,
                effectiveTenant,
                platform,
                externalChatId,
                chatType,
                triggerMode,
                normalizedAllowed,
                cmd.allowLegacyMembers() == null || cmd.allowLegacyMembers(),
                Boolean.TRUE.equals(cmd.topicModeEnabled()),
                trimToNull(cmd.botId()),
                cmd.enabled() == null || cmd.enabled(),
                now,
                now
        ));
    }

    public List<ImChatPolicy> listChatPolicies(String accountId) {
        return routingRepo.findChatPoliciesByAccount(accountId);
    }

    public void deleteChatPolicy(String accountId, String policyId) {
        ImChatPolicy p = routingRepo.findChatPolicyById(policyId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Chat policy not found"));
        if (!accountId.equals(p.accountId())) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Access denied");
        }
        routingRepo.deleteChatPolicy(policyId);
    }

    public WebhookDispatchResult handleOfficialWebhook(
            String platform,
            String rawBody,
            String signatureHeader,
            OfficialWebhookCommand cmd
    ) {
        String normPlatform = requirePlatform(platform);
        verifyHmacSignature(rawBody, signatureHeader);

        if (cmd == null || isBlank(cmd.externalMessageId())
                || isBlank(cmd.externalChatId())
                || isBlank(cmd.externalSenderId())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.webhook_payload_invalid",
                    "externalMessageId, externalChatId, and externalSenderId are required"
            );
        }

        String externalMsgId = cmd.externalMessageId().trim();
        String externalChatId = cmd.externalChatId().trim();
        String externalSenderId = cmd.externalSenderId().trim();
        String dispatchType = "card_action".equalsIgnoreCase(cmd.dispatchType()) ? "card_action" : "message";
        String promptPreview = previewText(isBlank(cmd.promptText()) ? cmd.actionId() : cmd.promptText());

        // Idempotent deduplication by (platform, externalMessageId)
        Optional<ImCloudDispatch> existingOpt = routingRepo.findDispatchByMessage(normPlatform, externalMsgId);
        if (existingOpt.isPresent()) {
            return new WebhookDispatchResult(existingOpt.get(), true);
        }

        long now = Instant.now().toEpochMilli();
        Optional<ImUserIdentityLink> linkOpt = routingRepo.findIdentityLink(normPlatform, externalSenderId)
                .filter(ImUserIdentityLink::enabled);
        String resolvedAccountId = linkOpt.map(ImUserIdentityLink::accountId).orElse(null);

        Optional<ImChatPolicy> policyOpt = routingRepo.findChatPolicy(normPlatform, externalChatId)
                .filter(ImChatPolicy::enabled);

        if (policyOpt.isPresent()) {
            ImChatPolicy chatPolicy = policyOpt.get();
            String denyReason = evaluateChatPolicy(chatPolicy, resolvedAccountId, externalSenderId, cmd, dispatchType);
            if (denyReason != null) {
                ImCloudDispatch denied = saveDispatch(
                        normPlatform, externalChatId, externalMsgId, externalSenderId,
                        resolvedAccountId != null ? resolvedAccountId : chatPolicy.accountId(),
                        null, null, dispatchType, "denied_policy", promptPreview, denyReason, now
                );
                return new WebhookDispatchResult(denied, false);
            }
        }

        if (linkOpt.isEmpty()) {
            ImCloudDispatch unlinked = saveDispatch(
                    normPlatform, externalChatId, externalMsgId, externalSenderId,
                    null, null, null, dispatchType, "unlinked_sender", promptPreview,
                    "external_sender_not_linked", now
            );
            return new WebhookDispatchResult(unlinked, false);
        }

        ImUserIdentityLink link = linkOpt.get();
        String tenantId = policyOpt.map(ImChatPolicy::tenantId).orElse("org-default");
        String botId = policyOpt.map(ImChatPolicy::botId).orElse(null);
        boolean topicMode = policyOpt.map(ImChatPolicy::topicModeEnabled).orElse(false);

        Optional<Device> targetOpt = selectOnlineDevice(link, botId);
        if (targetOpt.isEmpty()) {
            ImCloudDispatch offline = saveDispatch(
                    normPlatform, externalChatId, externalMsgId, externalSenderId,
                    link.accountId(), null, null, dispatchType, "queued_offline", promptPreview,
                    "no_online_remote_control_device", now
            );
            notifyOffline(link.accountId(), normPlatform, promptPreview, offline.id());
            return new WebhookDispatchResult(offline, false);
        }

        Device target = targetOpt.get();
        String cmdId = "dcmd_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String commandType = "card_action".equals(dispatchType) ? "im.card_action" : "im.execute_task";
        String payloadJson = buildCommandPayloadJson(
                normPlatform, externalChatId, externalMsgId, externalSenderId,
                cmd.promptText(), cmd.actionId(), cmd.actionPayloadJson(), topicMode, botId
        );

        deviceControlRepo.saveCommand(new DeviceControlCommand(
                cmdId,
                target.id(),
                link.accountId(),
                tenantId,
                commandType,
                payloadJson,
                "pending",
                null,
                "im:" + normPlatform + ":" + externalSenderId,
                now,
                null,
                now + policy.commandTtlSeconds() * 1000L
        ));

        ImCloudDispatch dispatched = saveDispatch(
                normPlatform, externalChatId, externalMsgId, externalSenderId,
                link.accountId(), target.id(), cmdId, dispatchType, "dispatched", promptPreview,
                commandType, now
        );

        recordAudit(link.accountId(), tenantId, "im.official.dispatched", dispatched.id(), "success",
                "{\"platform\":\"" + escapeJson(normPlatform) + "\",\"deviceId\":\"" + escapeJson(target.id()) + "\"}");
        publishEvent(tenantId, link.accountId(), "im.cloud_dispatched",
                "{\"dispatchId\":\"" + escapeJson(dispatched.id())
                        + "\",\"platform\":\"" + escapeJson(normPlatform)
                        + "\",\"deviceId\":\"" + escapeJson(target.id())
                        + "\",\"commandId\":\"" + escapeJson(cmdId) + "\"}");

        return new WebhookDispatchResult(dispatched, false);
    }

    public List<ImCloudDispatch> listDispatches(String accountId, int limit) {
        return routingRepo.findDispatchesByAccount(accountId, limit <= 0 ? 50 : limit);
    }

    public static String computeHmacSha256Hex(String secret, String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] digest = mac.doFinal((body == null ? "" : body).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to compute HMAC-SHA256", ex);
        }
    }

    private void verifyHmacSignature(String rawBody, String signatureHeader) {
        if (isBlank(signatureHeader)) {
            throw new DomainException(
                    ErrorCode.UNAUTHORIZED,
                    "error.im.webhook_signature_invalid",
                    "Missing X-Im-Signature header"
            );
        }
        String supplied = signatureHeader.trim().toLowerCase(Locale.ROOT);
        if (supplied.startsWith("sha256=")) {
            supplied = supplied.substring("sha256=".length());
        }
        String expected = computeHmacSha256Hex(policy.webhookSecret(), rawBody).toLowerCase(Locale.ROOT);
        boolean ok = MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                supplied.getBytes(StandardCharsets.UTF_8)
        );
        if (!ok) {
            throw new DomainException(
                    ErrorCode.UNAUTHORIZED,
                    "error.im.webhook_signature_invalid",
                    "Invalid IM webhook signature"
            );
        }
    }

    private String evaluateChatPolicy(
            ImChatPolicy chatPolicy,
            String resolvedAccountId,
            String externalSenderId,
            OfficialWebhookCommand cmd,
            String dispatchType
    ) {
        if ("mention".equals(chatPolicy.triggerMode())
                && "group".equals(chatPolicy.chatType())
                && !"card_action".equals(dispatchType)
                && !Boolean.TRUE.equals(cmd.mentioned())) {
            return "mention_required";
        }
        Set<String> allowlist = parseCsvSet(chatPolicy.allowedSenderIds());
        if ("owner_only".equals(chatPolicy.triggerMode())) {
            boolean isOwner = resolvedAccountId != null && resolvedAccountId.equals(chatPolicy.accountId());
            boolean inAllowlist = !allowlist.isEmpty() && allowlist.contains(externalSenderId);
            if (!isOwner && !inAllowlist) {
                return "owner_only_denied";
            }
        }
        if (!allowlist.isEmpty() && !allowlist.contains(externalSenderId)) {
            boolean legacyAllowed = chatPolicy.allowLegacyMembers() && Boolean.TRUE.equals(cmd.legacyMember());
            if (!legacyAllowed) {
                return "sender_not_in_allowlist";
            }
        }
        return null;
    }

    private Optional<Device> selectOnlineDevice(ImUserIdentityLink link, String botId) {
        List<Device> candidates = deviceRepo.findByAccountId(link.accountId()).stream()
                .filter(d -> d.online() && d.remoteControlEnabled())
                .toList();
        if (candidates.isEmpty()) {
            return Optional.empty();
        }
        if (!isBlank(botId) && sharingRepo != null) {
            Optional<String> boundDeviceId = sharingRepo.findBotBinding(botId.trim())
                    .filter(b -> link.accountId().equals(b.ownerAccountId()))
                    .map(BotDeviceBinding::deviceId);
            if (boundDeviceId.isPresent()) {
                Optional<Device> match = candidates.stream()
                        .filter(d -> d.id().equals(boundDeviceId.get()))
                        .findFirst();
                if (match.isPresent()) {
                    return match;
                }
            }
        }
        if (!isBlank(link.preferredDeviceId())) {
            Optional<Device> preferred = candidates.stream()
                    .filter(d -> d.id().equals(link.preferredDeviceId()))
                    .findFirst();
            if (preferred.isPresent()) {
                return preferred;
            }
        }
        return candidates.stream()
                .max(Comparator.comparingLong(Device::lastSeenAt));
    }

    private ImCloudDispatch saveDispatch(
            String platform,
            String externalChatId,
            String externalMessageId,
            String externalSenderId,
            String resolvedAccountId,
            String targetDeviceId,
            String deviceCommandId,
            String dispatchType,
            String status,
            String promptPreview,
            String detail,
            long createdAt
    ) {
        String id = "imd_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        return routingRepo.saveDispatch(new ImCloudDispatch(
                id,
                platform,
                externalChatId,
                externalMessageId,
                externalSenderId,
                resolvedAccountId,
                targetDeviceId,
                deviceCommandId,
                dispatchType,
                status,
                promptPreview,
                detail,
                createdAt
        ));
    }

    private void notifyOffline(String accountId, String platform, String promptPreview, String dispatchId) {
        if (notificationService == null) return;
        try {
            String body = isBlank(promptPreview) ? ("New " + platform + " message waiting for an online device.") : promptPreview;
            notificationService.sendNotification(accountId, new NotificationApplicationService.SendNotificationCommand(
                    "im_offline",
                    "IM message waiting for online device",
                    body,
                    "{\"dispatchId\":\"" + escapeJson(dispatchId) + "\",\"platform\":\"" + escapeJson(platform) + "\"}",
                    null
            ));
        } catch (Exception ignored) {
            // Non-blocking notification
        }
    }

    private void recordAudit(String actorId, String tenantId, String action, String resourceId, String outcome, String detailJson) {
        if (auditService == null) return;
        try {
            auditService.appendLog(actorId, new AuditApplicationService.AppendAuditCommand(
                    tenantId, action, "im", resourceId, outcome, detailJson
            ));
        } catch (Exception ignored) {
            // Non-blocking audit
        }
    }

    private void publishEvent(String tenantId, String actorAccountId, String topic, String payloadJson) {
        if (eventPublisher == null) return;
        try {
            eventPublisher.publishTenantEvent(tenantId, actorAccountId, topic, payloadJson);
        } catch (Exception ignored) {
            // Non-blocking SSE emit
        }
    }

    private static String buildCommandPayloadJson(
            String platform,
            String externalChatId,
            String externalMessageId,
            String externalSenderId,
            String promptText,
            String actionId,
            String actionPayloadJson,
            boolean topicMode,
            String botId
    ) {
        StringBuilder sb = new StringBuilder("{");
        sb.append("\"platform\":\"").append(escapeJson(platform)).append('"');
        sb.append(",\"externalChatId\":\"").append(escapeJson(externalChatId)).append('"');
        sb.append(",\"externalMessageId\":\"").append(escapeJson(externalMessageId)).append('"');
        sb.append(",\"externalSenderId\":\"").append(escapeJson(externalSenderId)).append('"');
        sb.append(",\"topicMode\":").append(topicMode);
        if (!isBlank(promptText)) {
            sb.append(",\"prompt\":\"").append(escapeJson(promptText)).append('"');
        }
        if (!isBlank(actionId)) {
            sb.append(",\"actionId\":\"").append(escapeJson(actionId)).append('"');
        }
        if (!isBlank(actionPayloadJson)) {
            sb.append(",\"actionPayload\":\"").append(escapeJson(actionPayloadJson)).append('"');
        }
        if (!isBlank(botId)) {
            sb.append(",\"botId\":\"").append(escapeJson(botId)).append('"');
        }
        sb.append('}');
        return sb.toString();
    }

    private static String requirePlatform(String raw) {
        String norm = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if (!SUPPORTED_OFFICIAL_PLATFORMS.contains(norm)) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.im.platform_unsupported",
                    "Unsupported official IM platform: " + norm
            );
        }
        return norm;
    }

    private static String normalizeCsv(String raw) {
        if (isBlank(raw)) return null;
        Set<String> items = Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toCollection(LinkedHashSet::new));
        return items.isEmpty() ? null : String.join(",", items);
    }

    private static Set<String> parseCsvSet(String csv) {
        if (isBlank(csv)) return Set.of();
        return Arrays.stream(csv.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toSet());
    }

    private static String previewText(String raw) {
        if (isBlank(raw)) return null;
        String trimmed = raw.trim().replaceAll("\\s+", " ");
        return trimmed.length() <= 200 ? trimmed : trimmed.substring(0, 200);
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "\\r")
                .replace("\t", "\\t");
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String trimToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }
}
