package vip.mate.mateone.application.security;

import vip.mate.mateone.domain.security.AuditHashChain;
import vip.mate.mateone.domain.security.SecurityAuditLog;
import vip.mate.mateone.domain.security.SecurityAuditLogRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class AuditApplicationService {

    public record AppendAuditCommand(
            String tenantId,
            String action,
            String resourceType,
            String resourceId,
            String outcome,
            String detailJson
    ) {
    }

    public record AuditVerificationResult(String tenantId, int entryCount, boolean chainValid) {
    }

    private final SecurityAuditLogRepository auditRepository;

    public AuditApplicationService(SecurityAuditLogRepository auditRepository) {
        this.auditRepository = auditRepository;
    }

    public synchronized SecurityAuditLog appendLog(String accountId, AppendAuditCommand cmd) {
        if (cmd == null || cmd.tenantId() == null || cmd.tenantId().isBlank()
                || cmd.action() == null || cmd.action().isBlank()
                || cmd.resourceType() == null || cmd.resourceType().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.audit.fields_required",
                    "tenantId, action, and resourceType are required");
        }
        String tenantId = cmd.tenantId().trim();
        String prevHash = auditRepository.findLatestByTenantId(tenantId)
                .map(SecurityAuditLog::entryHash)
                .orElse(AuditHashChain.GENESIS_HASH);
        String outcome = (cmd.outcome() == null || cmd.outcome().isBlank()) ? "success" : cmd.outcome().trim();
        long createdAt = Instant.now().toEpochMilli();
        // Ensure strictly monotonic timestamp inside same millisecond for deterministic ASC ordering
        long latestTs = auditRepository.findLatestByTenantId(tenantId)
                .map(SecurityAuditLog::createdAt)
                .orElse(0L);
        if (createdAt <= latestTs) {
            createdAt = latestTs + 1L;
        }
        String entryHash = AuditHashChain.computeEntryHash(
                tenantId,
                accountId,
                cmd.action().trim(),
                cmd.resourceType().trim(),
                cmd.resourceId(),
                outcome,
                cmd.detailJson(),
                prevHash,
                createdAt
        );
        return auditRepository.save(new SecurityAuditLog(
                UUID.randomUUID().toString(),
                tenantId,
                accountId,
                cmd.action().trim(),
                cmd.resourceType().trim(),
                cmd.resourceId(),
                outcome,
                cmd.detailJson(),
                prevHash,
                entryHash,
                createdAt
        ));
    }

    public List<SecurityAuditLog> listLogs(String tenantId) {
        return auditRepository.findByTenantIdOrderByCreatedAtAsc(tenantId);
    }

    public AuditVerificationResult verifyIntegrity(String tenantId) {
        List<SecurityAuditLog> logs = auditRepository.findByTenantIdOrderByCreatedAtAsc(tenantId);
        return new AuditVerificationResult(tenantId, logs.size(), AuditHashChain.verifyChain(logs));
    }
}
