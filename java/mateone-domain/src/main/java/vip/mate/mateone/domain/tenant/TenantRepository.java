package vip.mate.mateone.domain.tenant;

import java.util.List;
import java.util.Optional;

public interface TenantRepository {

    Tenant saveTenant(Tenant tenant);

    Optional<Tenant> findTenantById(String id);

    Optional<Tenant> findTenantBySlug(String slug);

    List<Tenant> findTenantsByAccountId(String accountId);

    WorkspaceMember saveMember(WorkspaceMember member);

    Optional<WorkspaceMember> findMember(String tenantId, String accountId);

    List<WorkspaceMember> findMembersByTenantId(String tenantId);

    void deleteMember(String tenantId, String accountId);
}
