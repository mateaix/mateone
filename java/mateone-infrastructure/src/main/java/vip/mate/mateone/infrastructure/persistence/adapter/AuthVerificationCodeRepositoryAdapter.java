package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.identity.AuthVerificationCode;
import vip.mate.mateone.domain.identity.AuthVerificationCodeRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.AuthVerificationCodeMapper;
import vip.mate.mateone.infrastructure.persistence.po.AuthVerificationCodePO;

import java.util.Optional;

@Repository
public class AuthVerificationCodeRepositoryAdapter implements AuthVerificationCodeRepository {

    private final AuthVerificationCodeMapper mapper;

    public AuthVerificationCodeRepositoryAdapter(AuthVerificationCodeMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public AuthVerificationCode save(AuthVerificationCode code) {
        AuthVerificationCodePO po = toPO(code);
        if (mapper.selectById(code.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return code;
    }

    @Override
    public Optional<AuthVerificationCode> findLatestActive(String channel, String target, String purpose) {
        AuthVerificationCodePO po = mapper.selectOne(new LambdaQueryWrapper<AuthVerificationCodePO>()
                .eq(AuthVerificationCodePO::getChannel, channel)
                .eq(AuthVerificationCodePO::getTarget, target)
                .eq(AuthVerificationCodePO::getPurpose, purpose)
                .eq(AuthVerificationCodePO::isConsumed, false)
                .orderByDesc(AuthVerificationCodePO::getCreatedAt)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(AuthVerificationCodeRepositoryAdapter::toDomain);
    }

    @Override
    public void invalidateActive(String channel, String target, String purpose) {
        mapper.update(null, new LambdaUpdateWrapper<AuthVerificationCodePO>()
                .eq(AuthVerificationCodePO::getChannel, channel)
                .eq(AuthVerificationCodePO::getTarget, target)
                .eq(AuthVerificationCodePO::getPurpose, purpose)
                .eq(AuthVerificationCodePO::isConsumed, false)
                .set(AuthVerificationCodePO::isConsumed, true));
    }

    private static AuthVerificationCodePO toPO(AuthVerificationCode c) {
        AuthVerificationCodePO po = new AuthVerificationCodePO();
        po.setId(c.id());
        po.setChannel(c.channel());
        po.setTarget(c.target());
        po.setPurpose(c.purpose());
        po.setCodeHash(c.codeHash());
        po.setAttempts(c.attempts());
        po.setMaxAttempts(c.maxAttempts());
        po.setConsumed(c.consumed());
        po.setExpiresAt(c.expiresAt());
        po.setCreatedAt(c.createdAt());
        return po;
    }

    private static AuthVerificationCode toDomain(AuthVerificationCodePO po) {
        return new AuthVerificationCode(
                po.getId(),
                po.getChannel(),
                po.getTarget(),
                po.getPurpose(),
                po.getCodeHash(),
                po.getAttempts(),
                po.getMaxAttempts(),
                po.isConsumed(),
                po.getExpiresAt(),
                po.getCreatedAt()
        );
    }
}
