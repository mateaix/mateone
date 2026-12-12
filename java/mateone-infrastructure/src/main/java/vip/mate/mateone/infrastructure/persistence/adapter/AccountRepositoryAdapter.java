package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.domain.shared.ThemeMode;
import vip.mate.mateone.infrastructure.persistence.mapper.AccountMapper;
import vip.mate.mateone.infrastructure.persistence.po.AccountPO;

import java.util.Optional;

@Repository
public class AccountRepositoryAdapter implements AccountRepository {

    private final AccountMapper mapper;

    public AccountRepositoryAdapter(AccountMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Account save(Account account) {
        AccountPO po = toPO(account);
        if (mapper.selectById(account.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return account;
    }

    @Override
    public Optional<Account> findById(String id) {
        return Optional.ofNullable(mapper.selectById(id)).map(AccountRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<Account> findByUsername(String username) {
        AccountPO po = mapper.selectOne(new LambdaQueryWrapper<AccountPO>()
                .eq(AccountPO::getUsername, username));
        return Optional.ofNullable(po).map(AccountRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<Account> findFirstLocalSkip() {
        AccountPO po = mapper.selectOne(new LambdaQueryWrapper<AccountPO>()
                .eq(AccountPO::isSkipLoginLocal, true)
                .orderByAsc(AccountPO::getCreatedAt)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(AccountRepositoryAdapter::toDomain);
    }

    @Override
    public boolean existsByUsername(String username) {
        return mapper.selectCount(new LambdaQueryWrapper<AccountPO>()
                .eq(AccountPO::getUsername, username)) > 0;
    }

    @Override
    public boolean existsByEmail(String email) {
        return mapper.selectCount(new LambdaQueryWrapper<AccountPO>()
                .eq(AccountPO::getEmail, email)) > 0;
    }

    private static AccountPO toPO(Account a) {
        AccountPO po = new AccountPO();
        po.setId(a.id());
        po.setUsername(a.username());
        po.setEmail(a.email());
        po.setPasswordHash(a.passwordHash());
        po.setDisplayName(a.displayName());
        po.setRegion(a.region());
        po.setLocale(a.locale().code());
        po.setThemeMode(a.themeMode().wireValue());
        po.setThemeId(a.themeId());
        po.setSkipLoginLocal(a.skipLoginLocal());
        po.setStatus(a.status());
        po.setRole(a.role());
        po.setCreatedAt(a.createdAt());
        po.setUpdatedAt(a.updatedAt());
        return po;
    }

    private static Account toDomain(AccountPO po) {
        return new Account(
                po.getId(),
                po.getUsername(),
                po.getEmail(),
                po.getPasswordHash(),
                po.getDisplayName(),
                po.getRegion(),
                LocaleCode.fromCode(po.getLocale()),
                ThemeMode.fromWire(po.getThemeMode()),
                po.getThemeId(),
                po.isSkipLoginLocal(),
                po.getStatus(),
                po.getRole(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }
}
