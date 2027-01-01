package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.im.ImChatPolicy;
import vip.mate.mateone.domain.im.ImCloudDispatch;
import vip.mate.mateone.domain.im.ImUserIdentityLink;
import vip.mate.mateone.domain.im.OfficialImRoutingRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.ImChatPolicyMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.ImCloudDispatchMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.ImUserIdentityLinkMapper;
import vip.mate.mateone.infrastructure.persistence.po.ImChatPolicyPO;
import vip.mate.mateone.infrastructure.persistence.po.ImCloudDispatchPO;
import vip.mate.mateone.infrastructure.persistence.po.ImUserIdentityLinkPO;

import java.util.List;
import java.util.Optional;

@Repository
public class OfficialImRoutingRepositoryAdapter implements OfficialImRoutingRepository {

    private final ImUserIdentityLinkMapper identityLinkMapper;
    private final ImChatPolicyMapper chatPolicyMapper;
    private final ImCloudDispatchMapper dispatchMapper;

    public OfficialImRoutingRepositoryAdapter(
            ImUserIdentityLinkMapper identityLinkMapper,
            ImChatPolicyMapper chatPolicyMapper,
            ImCloudDispatchMapper dispatchMapper
    ) {
        this.identityLinkMapper = identityLinkMapper;
        this.chatPolicyMapper = chatPolicyMapper;
        this.dispatchMapper = dispatchMapper;
    }

    @Override
    public ImUserIdentityLink saveIdentityLink(ImUserIdentityLink link) {
        ImUserIdentityLinkPO po = toIdentityPO(link);
        if (identityLinkMapper.selectById(link.id()) == null) {
            identityLinkMapper.insert(po);
        } else {
            identityLinkMapper.updateById(po);
        }
        return link;
    }

    @Override
    public Optional<ImUserIdentityLink> findIdentityLinkById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(identityLinkMapper.selectById(id.trim()))
                .map(OfficialImRoutingRepositoryAdapter::toIdentityDomain);
    }

    @Override
    public Optional<ImUserIdentityLink> findIdentityLink(String platform, String externalUserId) {
        if (platform == null || externalUserId == null) return Optional.empty();
        ImUserIdentityLinkPO po = identityLinkMapper.selectOne(new LambdaQueryWrapper<ImUserIdentityLinkPO>()
                .eq(ImUserIdentityLinkPO::getPlatform, platform)
                .eq(ImUserIdentityLinkPO::getExternalUserId, externalUserId)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(OfficialImRoutingRepositoryAdapter::toIdentityDomain);
    }

    @Override
    public List<ImUserIdentityLink> findIdentityLinksByAccount(String accountId) {
        return identityLinkMapper.selectList(new LambdaQueryWrapper<ImUserIdentityLinkPO>()
                        .eq(ImUserIdentityLinkPO::getAccountId, accountId)
                        .orderByDesc(ImUserIdentityLinkPO::getUpdatedAt))
                .stream()
                .map(OfficialImRoutingRepositoryAdapter::toIdentityDomain)
                .toList();
    }

    @Override
    public void deleteIdentityLink(String id) {
        identityLinkMapper.deleteById(id);
    }

    @Override
    public ImChatPolicy saveChatPolicy(ImChatPolicy policy) {
        ImChatPolicyPO po = toPolicyPO(policy);
        if (chatPolicyMapper.selectById(policy.id()) == null) {
            chatPolicyMapper.insert(po);
        } else {
            chatPolicyMapper.updateById(po);
        }
        return policy;
    }

    @Override
    public Optional<ImChatPolicy> findChatPolicyById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(chatPolicyMapper.selectById(id.trim()))
                .map(OfficialImRoutingRepositoryAdapter::toPolicyDomain);
    }

    @Override
    public Optional<ImChatPolicy> findChatPolicy(String platform, String externalChatId) {
        if (platform == null || externalChatId == null) return Optional.empty();
        ImChatPolicyPO po = chatPolicyMapper.selectOne(new LambdaQueryWrapper<ImChatPolicyPO>()
                .eq(ImChatPolicyPO::getPlatform, platform)
                .eq(ImChatPolicyPO::getExternalChatId, externalChatId)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(OfficialImRoutingRepositoryAdapter::toPolicyDomain);
    }

    @Override
    public List<ImChatPolicy> findChatPoliciesByAccount(String accountId) {
        return chatPolicyMapper.selectList(new LambdaQueryWrapper<ImChatPolicyPO>()
                        .eq(ImChatPolicyPO::getAccountId, accountId)
                        .orderByDesc(ImChatPolicyPO::getUpdatedAt))
                .stream()
                .map(OfficialImRoutingRepositoryAdapter::toPolicyDomain)
                .toList();
    }

    @Override
    public void deleteChatPolicy(String id) {
        chatPolicyMapper.deleteById(id);
    }

    @Override
    public ImCloudDispatch saveDispatch(ImCloudDispatch dispatch) {
        ImCloudDispatchPO po = toDispatchPO(dispatch);
        if (dispatchMapper.selectById(dispatch.id()) == null) {
            dispatchMapper.insert(po);
        } else {
            dispatchMapper.updateById(po);
        }
        return dispatch;
    }

    @Override
    public Optional<ImCloudDispatch> findDispatchByMessage(String platform, String externalMessageId) {
        if (platform == null || externalMessageId == null) return Optional.empty();
        ImCloudDispatchPO po = dispatchMapper.selectOne(new LambdaQueryWrapper<ImCloudDispatchPO>()
                .eq(ImCloudDispatchPO::getPlatform, platform)
                .eq(ImCloudDispatchPO::getExternalMessageId, externalMessageId)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(OfficialImRoutingRepositoryAdapter::toDispatchDomain);
    }

    @Override
    public List<ImCloudDispatch> findDispatchesByAccount(String accountId, int limit) {
        int lim = Math.max(1, Math.min(limit, 200));
        return dispatchMapper.selectList(new LambdaQueryWrapper<ImCloudDispatchPO>()
                        .eq(ImCloudDispatchPO::getResolvedAccountId, accountId)
                        .orderByDesc(ImCloudDispatchPO::getCreatedAt)
                        .last("LIMIT " + lim))
                .stream()
                .map(OfficialImRoutingRepositoryAdapter::toDispatchDomain)
                .toList();
    }

    private static ImUserIdentityLinkPO toIdentityPO(ImUserIdentityLink l) {
        ImUserIdentityLinkPO po = new ImUserIdentityLinkPO();
        po.setId(l.id());
        po.setAccountId(l.accountId());
        po.setPlatform(l.platform());
        po.setExternalUserId(l.externalUserId());
        po.setExternalDisplayName(l.externalDisplayName());
        po.setPreferredDeviceId(l.preferredDeviceId());
        po.setEnabled(l.enabled());
        po.setCreatedAt(l.createdAt());
        po.setUpdatedAt(l.updatedAt());
        return po;
    }

    private static ImUserIdentityLink toIdentityDomain(ImUserIdentityLinkPO po) {
        return new ImUserIdentityLink(
                po.getId(),
                po.getAccountId(),
                po.getPlatform(),
                po.getExternalUserId(),
                po.getExternalDisplayName(),
                po.getPreferredDeviceId(),
                po.isEnabled(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }

    private static ImChatPolicyPO toPolicyPO(ImChatPolicy p) {
        ImChatPolicyPO po = new ImChatPolicyPO();
        po.setId(p.id());
        po.setAccountId(p.accountId());
        po.setTenantId(p.tenantId());
        po.setPlatform(p.platform());
        po.setExternalChatId(p.externalChatId());
        po.setChatType(p.chatType());
        po.setTriggerMode(p.triggerMode());
        po.setAllowedSenderIds(p.allowedSenderIds());
        po.setAllowLegacyMembers(p.allowLegacyMembers());
        po.setTopicModeEnabled(p.topicModeEnabled());
        po.setBotId(p.botId());
        po.setEnabled(p.enabled());
        po.setCreatedAt(p.createdAt());
        po.setUpdatedAt(p.updatedAt());
        return po;
    }

    private static ImChatPolicy toPolicyDomain(ImChatPolicyPO po) {
        return new ImChatPolicy(
                po.getId(),
                po.getAccountId(),
                po.getTenantId(),
                po.getPlatform(),
                po.getExternalChatId(),
                po.getChatType(),
                po.getTriggerMode(),
                po.getAllowedSenderIds(),
                po.isAllowLegacyMembers(),
                po.isTopicModeEnabled(),
                po.getBotId(),
                po.isEnabled(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }

    private static ImCloudDispatchPO toDispatchPO(ImCloudDispatch d) {
        ImCloudDispatchPO po = new ImCloudDispatchPO();
        po.setId(d.id());
        po.setPlatform(d.platform());
        po.setExternalChatId(d.externalChatId());
        po.setExternalMessageId(d.externalMessageId());
        po.setExternalSenderId(d.externalSenderId());
        po.setResolvedAccountId(d.resolvedAccountId());
        po.setTargetDeviceId(d.targetDeviceId());
        po.setDeviceCommandId(d.deviceCommandId());
        po.setDispatchType(d.dispatchType());
        po.setStatus(d.status());
        po.setPromptPreview(d.promptPreview());
        po.setDetail(d.detail());
        po.setCreatedAt(d.createdAt());
        return po;
    }

    private static ImCloudDispatch toDispatchDomain(ImCloudDispatchPO po) {
        return new ImCloudDispatch(
                po.getId(),
                po.getPlatform(),
                po.getExternalChatId(),
                po.getExternalMessageId(),
                po.getExternalSenderId(),
                po.getResolvedAccountId(),
                po.getTargetDeviceId(),
                po.getDeviceCommandId(),
                po.getDispatchType(),
                po.getStatus(),
                po.getPromptPreview(),
                po.getDetail(),
                po.getCreatedAt()
        );
    }
}
