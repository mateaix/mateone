package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.tenant.Tenant;
import vip.mate.mateone.domain.tenant.TenantRepository;
import vip.mate.mateone.domain.tenant.WorkspaceMember;
import vip.mate.mateone.infrastructure.persistence.mapper.TenantMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.WorkspaceMemberMapper;
import vip.mate.mateone.infrastructure.persistence.po.TenantPO;
import vip.mate.mateone.infrastructure.persistence.po.WorkspaceMemberPO;

import java.util.List;
import java.util.Optional;

@Repository
public class TenantRepositoryAdapter implements TenantRepository {

    private final TenantMapper tenantMapper;
    private final WorkspaceMemberMapper memberMapper;

    public TenantRepositoryAdapter(TenantMapper tenantMapper, WorkspaceMemberMapper memberMapper) {
        this.tenantMapper = tenantMapper;
        this.memberMapper = memberMapper;
    }

    @Override
    public Tenant saveTenant(Tenant tenant) {
        TenantPO po = new TenantPO();
        po.setId(tenant.id());
        po.setSlug(tenant.slug());
        po.setName(tenant.name());
        po.setPlan(tenant.plan());
        po.setStatus(tenant.status());
        po.setCreatedByAccountId(tenant.createdByAccountId());
        po.setCreatedAt(tenant.createdAt());
        if (tenantMapper.selectById(tenant.id()) == null) {
            tenantMapper.insert(po);
        } else {
            tenantMapper.updateById(po);
        }
        return tenant;
    }

    @Override
    public Optional<Tenant> findTenantById(String id) {
        return Optional.ofNullable(tenantMapper.selectById(id)).map(TenantRepositoryAdapter::toTenant);
    }

    @Override
    public Optional<Tenant> findTenantBySlug(String slug) {
        TenantPO po = tenantMapper.selectOne(new LambdaQueryWrapper<TenantPO>()
                .eq(TenantPO::getSlug, slug));
        return Optional.ofNullable(po).map(TenantRepositoryAdapter::toTenant);
    }

    @Override
    public List<Tenant> findTenantsByAccountId(String accountId) {
        List<String> tenantIds = memberMapper.selectList(new LambdaQueryWrapper<WorkspaceMemberPO>()
                        .eq(WorkspaceMemberPO::getAccountId, accountId))
                .stream()
                .map(WorkspaceMemberPO::getTenantId)
                .distinct()
                .toList();
        if (tenantIds.isEmpty()) {
            return List.of();
        }
        return tenantMapper.selectList(new LambdaQueryWrapper<TenantPO>()
                        .in(TenantPO::getId, tenantIds)
                        .orderByAsc(TenantPO::getCreatedAt))
                .stream()
                .map(TenantRepositoryAdapter::toTenant)
                .toList();
    }

    @Override
    public WorkspaceMember saveMember(WorkspaceMember member) {
        WorkspaceMemberPO po = new WorkspaceMemberPO();
        po.setId(member.id());
        po.setTenantId(member.tenantId());
        po.setAccountId(member.accountId());
        po.setRole(member.role());
        po.setStatus(member.status());
        po.setCreatedAt(member.createdAt());
        if (memberMapper.selectById(member.id()) == null) {
            memberMapper.insert(po);
        } else {
            memberMapper.updateById(po);
        }
        return member;
    }

    @Override
    public Optional<WorkspaceMember> findMember(String tenantId, String accountId) {
        WorkspaceMemberPO po = memberMapper.selectOne(new LambdaQueryWrapper<WorkspaceMemberPO>()
                .eq(WorkspaceMemberPO::getTenantId, tenantId)
                .eq(WorkspaceMemberPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(TenantRepositoryAdapter::toMember);
    }

    @Override
    public List<WorkspaceMember> findMembersByTenantId(String tenantId) {
        return memberMapper.selectList(new LambdaQueryWrapper<WorkspaceMemberPO>()
                        .eq(WorkspaceMemberPO::getTenantId, tenantId)
                        .orderByAsc(WorkspaceMemberPO::getCreatedAt))
                .stream()
                .map(TenantRepositoryAdapter::toMember)
                .toList();
    }

    @Override
    public void deleteMember(String tenantId, String accountId) {
        memberMapper.delete(new LambdaQueryWrapper<WorkspaceMemberPO>()
                .eq(WorkspaceMemberPO::getTenantId, tenantId)
                .eq(WorkspaceMemberPO::getAccountId, accountId));
    }

    private static Tenant toTenant(TenantPO po) {
        return new Tenant(
                po.getId(),
                po.getSlug(),
                po.getName(),
                po.getPlan(),
                po.getStatus(),
                po.getCreatedByAccountId(),
                po.getCreatedAt()
        );
    }

    private static WorkspaceMember toMember(WorkspaceMemberPO po) {
        return new WorkspaceMember(
                po.getId(),
                po.getTenantId(),
                po.getAccountId(),
                po.getRole(),
                po.getStatus(),
                po.getCreatedAt()
        );
    }
}
