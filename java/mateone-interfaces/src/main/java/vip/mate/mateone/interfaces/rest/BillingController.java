package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.modelaccess.SaasBillingApplicationService;
import vip.mate.mateone.domain.modelaccess.AccountWallet;
import vip.mate.mateone.domain.modelaccess.CreditLedgerEntry;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/billing")
public class BillingController {

    public record RechargeRequest(
            long amountUsdMicros,
            String planTier,
            String note
    ) {
    }

    private final SaasBillingApplicationService billingService;

    public BillingController(SaasBillingApplicationService billingService) {
        this.billingService = billingService;
    }

    @GetMapping("/wallet")
    public ApiResponse<AccountWallet> getWallet() {
        return ApiResponse.ok(billingService.getOrCreateWallet(AuthContext.requireAccountId()));
    }

    @PostMapping("/recharge")
    public ApiResponse<AccountWallet> recharge(@RequestBody RechargeRequest req) {
        return ApiResponse.ok(billingService.rechargeCredits(
                AuthContext.requireAccountId(),
                req != null ? req.amountUsdMicros() : 0L,
                req != null ? req.planTier() : null,
                req != null ? req.note() : null
        ));
    }

    @GetMapping("/ledger")
    public ApiResponse<List<CreditLedgerEntry>> listLedger(
            @RequestParam(value = "limit", defaultValue = "30") int limit
    ) {
        return ApiResponse.ok(billingService.listLedger(AuthContext.requireAccountId(), limit));
    }

    @GetMapping("/managed-models")
    public ApiResponse<List<SaasBillingApplicationService.ManagedCloudModelView>> listManagedModels(
            @RequestParam(value = "includeDisabled", defaultValue = "false") boolean includeDisabled
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(billingService.listManagedModels(includeDisabled));
    }

    @PostMapping("/managed-models")
    public ApiResponse<SaasBillingApplicationService.ManagedCloudModelView> upsertManagedModel(
            @RequestBody SaasBillingApplicationService.UpsertManagedModelCommand cmd
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(billingService.upsertManagedModel(cmd));
    }

    @DeleteMapping("/managed-models/{id}")
    public ApiResponse<Void> deleteManagedModel(@PathVariable("id") String id) {
        AuthContext.requireAccountId();
        billingService.deleteManagedModel(id);
        return ApiResponse.ok(null);
    }
}
