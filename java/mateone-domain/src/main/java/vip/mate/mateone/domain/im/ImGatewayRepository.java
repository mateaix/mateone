package vip.mate.mateone.domain.im;

import java.util.List;
import java.util.Optional;

public interface ImGatewayRepository {

    ImBinding saveBinding(ImBinding binding);

    Optional<ImBinding> findBindingByIdAndAccountId(String id, String accountId);

    Optional<ImBinding> findBindingByAccountPlatformChannel(String accountId, String platform, String externalChannelId);

    List<ImBinding> findBindingsByAccountId(String accountId, String platform);

    void deleteBindingByIdAndAccountId(String id, String accountId);

    ImMessage saveMessage(ImMessage message);

    List<ImMessage> findMessagesByBindingId(String bindingId);

    default Optional<ImAccountDefaults> findDefaultsByAccountId(String accountId) {
        return Optional.empty();
    }

    default ImAccountDefaults saveDefaults(ImAccountDefaults defaults) {
        return defaults;
    }
}
