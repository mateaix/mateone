package vip.mate.mateone.interfaces.web;

import org.springframework.stereotype.Component;
import vip.mate.mateone.application.port.RealtimeEventPublisherPort;
import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.domain.tenant.TenantRepository;
import vip.mate.mateone.domain.tenant.WorkspaceMember;

import java.util.LinkedHashSet;
import java.util.Set;

@Component
public class EventBusRealtimeEventPublisher implements RealtimeEventPublisherPort {

    private final EventBusService eventBus;
    private final TenantRepository tenantRepository;

    public EventBusRealtimeEventPublisher(
            EventBusService eventBus,
            TenantRepository tenantRepository
    ) {
        this.eventBus = eventBus;
        this.tenantRepository = tenantRepository;
    }

    @Override
    public void publishTenantEvent(String tenantId, String actorAccountId, String topic, String payloadJson) {
        String normalizedTenant = EnterpriseTenantAccessGuard.normalizeTenantId(tenantId);
        if (!EnterpriseTenantAccessGuard.DEFAULT_TENANT_ID.equals(normalizedTenant)
                && tenantRepository.findTenantById(normalizedTenant).isPresent()) {
            Set<String> targets = new LinkedHashSet<>();
            for (WorkspaceMember member : tenantRepository.findMembersByTenantId(normalizedTenant)) {
                if (member.accountId() != null && !member.accountId().isBlank()) {
                    targets.add(member.accountId());
                }
            }
            if (actorAccountId != null && !actorAccountId.isBlank()) {
                targets.add(actorAccountId.trim());
            }
            eventBus.publishToAccounts(targets, topic, payloadJson);
            return;
        }
        eventBus.publishToAllConnectedIncluding(actorAccountId, topic, payloadJson);
    }
}
