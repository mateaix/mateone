package vip.mate.mateone.domain.modelaccess;

import java.util.List;
import java.util.Optional;

public interface BillingRepository {

    Optional<AccountWallet> findWalletByAccountId(String accountId);

    AccountWallet saveWallet(AccountWallet wallet);

    CreditLedgerEntry saveLedgerEntry(CreditLedgerEntry entry);

    List<CreditLedgerEntry> findLedgerByAccountId(String accountId, int limit);

    List<ManagedCloudModel> findAllManagedModels();

    Optional<ManagedCloudModel> findManagedModelById(String id);

    Optional<ManagedCloudModel> findManagedModelByModelId(String modelId);

    ManagedCloudModel saveManagedModel(ManagedCloudModel model);

    void deleteManagedModelById(String id);
}
