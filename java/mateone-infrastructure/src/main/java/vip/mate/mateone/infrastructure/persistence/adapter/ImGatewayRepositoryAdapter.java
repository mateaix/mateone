package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.im.ImAccountDefaults;
import vip.mate.mateone.domain.im.ImBinding;
import vip.mate.mateone.domain.im.ImGatewayRepository;
import vip.mate.mateone.domain.im.ImMessage;
import vip.mate.mateone.infrastructure.persistence.mapper.ImAccountDefaultsMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.ImBindingMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.ImMessageMapper;
import vip.mate.mateone.infrastructure.persistence.po.ImAccountDefaultsPO;
import vip.mate.mateone.infrastructure.persistence.po.ImBindingPO;
import vip.mate.mateone.infrastructure.persistence.po.ImMessagePO;

import java.util.List;
import java.util.Locale;
import java.util.Optional;

@Repository
public class ImGatewayRepositoryAdapter implements ImGatewayRepository {

    private final ImBindingMapper bindingMapper;
    private final ImMessageMapper messageMapper;
    private final ImAccountDefaultsMapper defaultsMapper;

    public ImGatewayRepositoryAdapter(
            ImBindingMapper bindingMapper,
            ImMessageMapper messageMapper,
            ImAccountDefaultsMapper defaultsMapper
    ) {
        this.bindingMapper = bindingMapper;
        this.messageMapper = messageMapper;
        this.defaultsMapper = defaultsMapper;
    }

    @Override
    public ImBinding saveBinding(ImBinding b) {
        ImBindingPO po = toBindingPO(b);
        if (bindingMapper.selectById(b.id()) == null) {
            bindingMapper.insert(po);
        } else {
            bindingMapper.updateById(po);
        }
        return b;
    }

    @Override
    public Optional<ImBinding> findBindingByIdAndAccountId(String id, String accountId) {
        ImBindingPO po = bindingMapper.selectOne(new LambdaQueryWrapper<ImBindingPO>()
                .eq(ImBindingPO::getId, id)
                .eq(ImBindingPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(ImGatewayRepositoryAdapter::toBindingDomain);
    }

    @Override
    public Optional<ImBinding> findBindingByAccountPlatformChannel(
            String accountId,
            String platform,
            String externalChannelId
    ) {
        ImBindingPO po = bindingMapper.selectOne(new LambdaQueryWrapper<ImBindingPO>()
                .eq(ImBindingPO::getAccountId, accountId)
                .eq(ImBindingPO::getPlatform, platform.toLowerCase(Locale.ROOT))
                .eq(ImBindingPO::getExternalChannelId, externalChannelId));
        return Optional.ofNullable(po).map(ImGatewayRepositoryAdapter::toBindingDomain);
    }

    @Override
    public List<ImBinding> findBindingsByAccountId(String accountId, String platform) {
        LambdaQueryWrapper<ImBindingPO> wrapper = new LambdaQueryWrapper<ImBindingPO>()
                .eq(ImBindingPO::getAccountId, accountId);
        if (platform != null && !platform.isBlank()) {
            wrapper.eq(ImBindingPO::getPlatform, platform.trim().toLowerCase(Locale.ROOT));
        }
        wrapper.orderByDesc(ImBindingPO::getUpdatedAt);
        return bindingMapper.selectList(wrapper).stream()
                .map(ImGatewayRepositoryAdapter::toBindingDomain)
                .toList();
    }

    @Override
    public void deleteBindingByIdAndAccountId(String id, String accountId) {
        bindingMapper.delete(new LambdaQueryWrapper<ImBindingPO>()
                .eq(ImBindingPO::getId, id)
                .eq(ImBindingPO::getAccountId, accountId));
    }

    @Override
    public ImMessage saveMessage(ImMessage msg) {
        ImMessagePO po = new ImMessagePO();
        po.setId(msg.id());
        po.setBindingId(msg.bindingId());
        po.setDirection(msg.direction());
        po.setExternalMessageId(msg.externalMessageId());
        po.setSenderId(msg.senderId());
        po.setContentText(msg.contentText());
        po.setAttachmentsJson(msg.attachmentsJson());
        po.setStatus(msg.status());
        po.setCreatedAt(msg.createdAt());
        if (messageMapper.selectById(msg.id()) == null) {
            messageMapper.insert(po);
        } else {
            messageMapper.updateById(po);
        }
        return msg;
    }

    @Override
    public List<ImMessage> findMessagesByBindingId(String bindingId) {
        return messageMapper.selectList(new LambdaQueryWrapper<ImMessagePO>()
                        .eq(ImMessagePO::getBindingId, bindingId)
                        .orderByAsc(ImMessagePO::getCreatedAt))
                .stream()
                .map(po -> new ImMessage(
                        po.getId(), po.getBindingId(), po.getDirection(),
                        po.getExternalMessageId(), po.getSenderId(), po.getContentText(),
                        po.getAttachmentsJson(), po.getStatus(), po.getCreatedAt()
                ))
                .toList();
    }

    @Override
    public Optional<ImAccountDefaults> findDefaultsByAccountId(String accountId) {
        ImAccountDefaultsPO po = defaultsMapper.selectById(accountId);
        return Optional.ofNullable(po).map(p -> new ImAccountDefaults(
                p.getAccountId(),
                p.getDefaultBotId(),
                p.getDefaultWorkingDir(),
                p.getGroupPolicy() != null && !p.getGroupPolicy().isBlank() ? p.getGroupPolicy() : "mention_only",
                p.isAutoChunk(),
                p.getUpdatedAt()
        ));
    }

    @Override
    public ImAccountDefaults saveDefaults(ImAccountDefaults d) {
        ImAccountDefaultsPO po = new ImAccountDefaultsPO();
        po.setAccountId(d.accountId());
        po.setDefaultBotId(d.defaultBotId());
        po.setDefaultWorkingDir(d.defaultWorkingDir());
        po.setGroupPolicy(d.groupPolicy());
        po.setAutoChunk(d.autoChunk());
        po.setUpdatedAt(d.updatedAt());
        if (defaultsMapper.selectById(d.accountId()) == null) {
            defaultsMapper.insert(po);
        } else {
            defaultsMapper.updateById(po);
        }
        return d;
    }

    private static ImBindingPO toBindingPO(ImBinding b) {
        ImBindingPO po = new ImBindingPO();
        po.setId(b.id());
        po.setAccountId(b.accountId());
        po.setPlatform(b.platform());
        po.setExternalChannelId(b.externalChannelId());
        po.setSessionId(b.sessionId());
        po.setBotId(b.botId());
        po.setCredentialsEncrypted(b.credentialsEncrypted());
        po.setSyncCursor(b.syncCursor());
        po.setEnabled(b.enabled());
        po.setCreatedAt(b.createdAt());
        po.setUpdatedAt(b.updatedAt());
        return po;
    }

    private static ImBinding toBindingDomain(ImBindingPO po) {
        return new ImBinding(
                po.getId(), po.getAccountId(), po.getPlatform(), po.getExternalChannelId(),
                po.getSessionId(), po.getBotId(), po.getCredentialsEncrypted(),
                po.getSyncCursor(), po.isEnabled(), po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
