package vip.mate.mateone.domain.im;

import java.util.List;
import java.util.Optional;

public interface OfficialImRoutingRepository {

    ImUserIdentityLink saveIdentityLink(ImUserIdentityLink link);

    Optional<ImUserIdentityLink> findIdentityLinkById(String id);

    Optional<ImUserIdentityLink> findIdentityLink(String platform, String externalUserId);

    List<ImUserIdentityLink> findIdentityLinksByAccount(String accountId);

    void deleteIdentityLink(String id);

    ImChatPolicy saveChatPolicy(ImChatPolicy policy);

    Optional<ImChatPolicy> findChatPolicyById(String id);

    Optional<ImChatPolicy> findChatPolicy(String platform, String externalChatId);

    List<ImChatPolicy> findChatPoliciesByAccount(String accountId);

    void deleteChatPolicy(String id);

    ImCloudDispatch saveDispatch(ImCloudDispatch dispatch);

    Optional<ImCloudDispatch> findDispatchByMessage(String platform, String externalMessageId);

    List<ImCloudDispatch> findDispatchesByAccount(String accountId, int limit);
}
