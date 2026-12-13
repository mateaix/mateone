package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.modelaccess.AccountWallet;
import vip.mate.mateone.domain.modelaccess.BillingRepository;
import vip.mate.mateone.domain.modelaccess.CreditLedgerEntry;
import vip.mate.mateone.domain.modelaccess.ManagedCloudModel;
import vip.mate.mateone.infrastructure.persistence.mapper.AccountWalletMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.CreditLedgerEntryMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.ManagedCloudModelMapper;
import vip.mate.mateone.infrastructure.persistence.po.AccountWalletPO;
import vip.mate.mateone.infrastructure.persistence.po.CreditLedgerEntryPO;
import vip.mate.mateone.infrastructure.persistence.po.ManagedCloudModelPO;

import java.util.List;
import java.util.Optional;

@Repository
public class BillingRepositoryAdapter implements BillingRepository {

    private final AccountWalletMapper walletMapper;
    private final CreditLedgerEntryMapper ledgerMapper;
    private final ManagedCloudModelMapper managedModelMapper;

    public BillingRepositoryAdapter(
            AccountWalletMapper walletMapper,
            CreditLedgerEntryMapper ledgerMapper,
            ManagedCloudModelMapper managedModelMapper
    ) {
        this.walletMapper = walletMapper;
        this.ledgerMapper = ledgerMapper;
        this.managedModelMapper = managedModelMapper;
    }

    @Override
    public Optional<AccountWallet> findWalletByAccountId(String accountId) {
        return Optional.ofNullable(walletMapper.selectById(accountId))
                .map(BillingRepositoryAdapter::toDomain);
    }

    @Override
    public AccountWallet saveWallet(AccountWallet w) {
        AccountWalletPO po = new AccountWalletPO();
        po.setAccountId(w.accountId());
        po.setPlanTier(w.planTier());
        po.setBalanceUsdMicros(w.balanceUsdMicros());
        po.setMonthlyGrantUsdMicros(w.monthlyGrantUsdMicros());
        po.setTotalSpentUsdMicros(w.totalSpentUsdMicros());
        po.setTotalRechargedUsdMicros(w.totalRechargedUsdMicros());
        po.setUpdatedAt(w.updatedAt());
        if (walletMapper.selectById(w.accountId()) == null) {
            walletMapper.insert(po);
        } else {
            walletMapper.updateById(po);
        }
        return w;
    }

    @Override
    public CreditLedgerEntry saveLedgerEntry(CreditLedgerEntry e) {
        CreditLedgerEntryPO po = new CreditLedgerEntryPO();
        po.setId(e.id());
        po.setAccountId(e.accountId());
        po.setEntryType(e.entryType());
        po.setAmountUsdMicros(e.amountUsdMicros());
        po.setBalanceAfterMicros(e.balanceAfterMicros());
        po.setProviderId(e.providerId());
        po.setModelId(e.modelId());
        po.setInputTokens(e.inputTokens());
        po.setOutputTokens(e.outputTokens());
        po.setDescription(e.description());
        po.setCreatedAt(e.createdAt());
        if (ledgerMapper.selectById(e.id()) == null) {
            ledgerMapper.insert(po);
        } else {
            ledgerMapper.updateById(po);
        }
        return e;
    }

    @Override
    public List<CreditLedgerEntry> findLedgerByAccountId(String accountId, int limit) {
        return ledgerMapper.selectList(new LambdaQueryWrapper<CreditLedgerEntryPO>()
                        .eq(CreditLedgerEntryPO::getAccountId, accountId)
                        .orderByDesc(CreditLedgerEntryPO::getCreatedAt)
                        .last("LIMIT " + Math.max(1, limit)))
                .stream()
                .map(BillingRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<ManagedCloudModel> findAllManagedModels() {
        return managedModelMapper.selectList(new LambdaQueryWrapper<ManagedCloudModelPO>()
                        .orderByAsc(ManagedCloudModelPO::getSortOrder)
                        .orderByAsc(ManagedCloudModelPO::getModelId))
                .stream()
                .map(BillingRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public Optional<ManagedCloudModel> findManagedModelById(String id) {
        return Optional.ofNullable(managedModelMapper.selectById(id))
                .map(BillingRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<ManagedCloudModel> findManagedModelByModelId(String modelId) {
        ManagedCloudModelPO po = managedModelMapper.selectOne(new LambdaQueryWrapper<ManagedCloudModelPO>()
                .eq(ManagedCloudModelPO::getModelId, modelId));
        return Optional.ofNullable(po).map(BillingRepositoryAdapter::toDomain);
    }

    @Override
    public ManagedCloudModel saveManagedModel(ManagedCloudModel m) {
        ManagedCloudModelPO po = new ManagedCloudModelPO();
        po.setId(m.id());
        po.setModelId(m.modelId());
        po.setDisplayName(m.displayName());
        po.setVendor(m.vendor());
        po.setProtocolType(m.protocolType());
        po.setUpstreamBaseUrl(m.upstreamBaseUrl());
        po.setApiKeyEncrypted(m.apiKeyEncrypted());
        po.setInputCostPerMtokMicros(m.inputCostPerMtokMicros());
        po.setOutputCostPerMtokMicros(m.outputCostPerMtokMicros());
        po.setContextWindow(m.contextWindow());
        po.setSupportsThinking(m.supportsThinking());
        po.setSupportsVision(m.supportsVision());
        po.setEnabled(m.enabled());
        po.setSortOrder(m.sortOrder());
        po.setCreatedAt(m.createdAt());
        po.setUpdatedAt(m.updatedAt());
        if (managedModelMapper.selectById(m.id()) == null) {
            managedModelMapper.insert(po);
        } else {
            managedModelMapper.updateById(po);
        }
        return m;
    }

    @Override
    public void deleteManagedModelById(String id) {
        managedModelMapper.deleteById(id);
    }

    private static AccountWallet toDomain(AccountWalletPO po) {
        return new AccountWallet(
                po.getAccountId(),
                po.getPlanTier(),
                po.getBalanceUsdMicros(),
                po.getMonthlyGrantUsdMicros(),
                po.getTotalSpentUsdMicros(),
                po.getTotalRechargedUsdMicros(),
                po.getUpdatedAt()
        );
    }

    private static CreditLedgerEntry toDomain(CreditLedgerEntryPO po) {
        return new CreditLedgerEntry(
                po.getId(),
                po.getAccountId(),
                po.getEntryType(),
                po.getAmountUsdMicros(),
                po.getBalanceAfterMicros(),
                po.getProviderId(),
                po.getModelId(),
                po.getInputTokens(),
                po.getOutputTokens(),
                po.getDescription(),
                po.getCreatedAt()
        );
    }

    private static ManagedCloudModel toDomain(ManagedCloudModelPO po) {
        return new ManagedCloudModel(
                po.getId(),
                po.getModelId(),
                po.getDisplayName(),
                po.getVendor(),
                po.getProtocolType(),
                po.getUpstreamBaseUrl(),
                po.getApiKeyEncrypted(),
                po.getInputCostPerMtokMicros(),
                po.getOutputCostPerMtokMicros(),
                po.getContextWindow(),
                po.isSupportsThinking(),
                po.isSupportsVision(),
                po.isEnabled(),
                po.getSortOrder(),
                po.getCreatedAt(),
                po.getUpdatedAt()
        );
    }
}
