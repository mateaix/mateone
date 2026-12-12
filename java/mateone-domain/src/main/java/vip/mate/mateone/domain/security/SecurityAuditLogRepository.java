package vip.mate.mateone.domain.security;

import java.util.List;
import java.util.Optional;

public interface SecurityAuditLogRepository {

    SecurityAuditLog save(SecurityAuditLog log);

    Optional<SecurityAuditLog> findLatestByTenantId(String tenantId);

    List<SecurityAuditLog> findByTenantIdOrderByCreatedAtAsc(String tenantId);
}
