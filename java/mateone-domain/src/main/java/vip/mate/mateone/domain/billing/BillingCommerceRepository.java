package vip.mate.mateone.domain.billing;

import java.util.List;
import java.util.Optional;

public interface BillingCommerceRepository {
    BillingOrder saveOrder(BillingOrder order);

    Optional<BillingOrder> findOrderById(String id);

    Optional<BillingOrder> findOrderByIdempotencyKey(String accountId, String idempotencyKey);

    List<BillingOrder> findOrdersByAccountId(String accountId, int limit);

    BillingSubscription saveSubscription(BillingSubscription sub);

    Optional<BillingSubscription> findSubscriptionById(String id);

    Optional<BillingSubscription> findLatestSubscriptionByAccountId(String accountId);

    BillingRefundRequest saveRefundRequest(BillingRefundRequest request);

    Optional<BillingRefundRequest> findRefundRequestById(String id);

    List<BillingRefundRequest> findRefundRequestsByOrderId(String orderId);

    List<BillingRefundRequest> findRefundRequestsByAccountId(String accountId);

    List<BillingRefundRequest> findAllRefundRequests();

    BillingTaxInvoice saveTaxInvoice(BillingTaxInvoice invoice);

    Optional<BillingTaxInvoice> findTaxInvoiceById(String id);

    List<BillingTaxInvoice> findTaxInvoicesByOrderId(String orderId);

    List<BillingTaxInvoice> findTaxInvoicesByAccountId(String accountId);

    BillingGiftCard saveGiftCard(BillingGiftCard card);

    Optional<BillingGiftCard> findGiftCardById(String id);

    Optional<BillingGiftCard> findGiftCardByCodeHash(String codeHash);

    List<BillingGiftCard> findAllGiftCards();
}
