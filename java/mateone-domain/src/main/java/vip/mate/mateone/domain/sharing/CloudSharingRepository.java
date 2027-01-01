package vip.mate.mateone.domain.sharing;

import java.util.List;
import java.util.Optional;

public interface CloudSharingRepository {

    CloudShareGrant saveGrant(CloudShareGrant grant);

    Optional<CloudShareGrant> findGrantById(String id);

    Optional<CloudShareGrant> findGrantByTokenHash(String tokenHash);

    List<CloudShareGrant> findGrantsByOwner(String ownerAccountId);

    List<CloudShareGrant> findGrantsByGrantee(String granteeAccountId);

    List<CloudShareGrant> findActiveGrantsForGranteeAndResource(
            String granteeAccountId,
            String grantType,
            String resourceId
    );

    BotDeviceBinding saveBotBinding(BotDeviceBinding binding);

    Optional<BotDeviceBinding> findBotBinding(String botId);

    List<BotDeviceBinding> findBotBindingsByOwner(String ownerAccountId);
}
