package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.bot.BotProfile;
import vip.mate.mateone.domain.bot.BotProfileRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.BotProfileMapper;
import vip.mate.mateone.infrastructure.persistence.po.BotProfilePO;

import java.util.List;
import java.util.Optional;

@Repository
public class BotProfileRepositoryAdapter implements BotProfileRepository {

    private final BotProfileMapper mapper;

    public BotProfileRepositoryAdapter(BotProfileMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public BotProfile save(BotProfile b) {
        BotProfilePO po = toPO(b);
        if (mapper.selectById(b.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return b;
    }

    @Override
    public List<BotProfile> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<BotProfilePO>()
                        .eq(BotProfilePO::getAccountId, accountId)
                        .orderByDesc(BotProfilePO::getUpdatedAt))
                .stream()
                .map(BotProfileRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<BotProfile> findByIdAndAccountId(String id, String accountId) {
        BotProfilePO po = mapper.selectOne(new LambdaQueryWrapper<BotProfilePO>()
                .eq(BotProfilePO::getId, id)
                .eq(BotProfilePO::getAccountId, accountId));
        return Optional.ofNullable(po).map(BotProfileRepositoryAdapter::toDomain);
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<BotProfilePO>()
                .eq(BotProfilePO::getId, id)
                .eq(BotProfilePO::getAccountId, accountId));
    }

    private static BotProfilePO toPO(BotProfile b) {
        BotProfilePO po = new BotProfilePO();
        po.setId(b.id());
        po.setAccountId(b.accountId());
        po.setName(b.name());
        po.setAvatarJson(b.avatarJson());
        po.setRolePrompt(b.rolePrompt());
        po.setSystemInstructions(b.systemInstructions());
        po.setDefaultHarness(b.defaultHarness());
        po.setDefaultModel(b.defaultModel());
        po.setSkillsJson(b.skillsJson());
        po.setToolsJson(b.toolsJson());
        po.setVersion(b.version());
        po.setCloud(b.isCloud());
        po.setCreatedAt(b.createdAt());
        po.setUpdatedAt(b.updatedAt());
        return po;
    }

    private static BotProfile toDomain(BotProfilePO po) {
        return new BotProfile(
                po.getId(), po.getAccountId(), po.getName(), po.getAvatarJson(),
                po.getRolePrompt(), po.getSystemInstructions(), po.getDefaultHarness(),
                po.getDefaultModel(), po.getSkillsJson(), po.getToolsJson(),
                po.getVersion(), po.isCloud(), po.getCreatedAt(), po.getUpdatedAt()
        );
    }
}
