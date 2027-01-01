package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.billing.BillingCommerceRepository;
import vip.mate.mateone.domain.billing.BillingGiftCard;
import vip.mate.mateone.domain.billing.BillingOrder;
import vip.mate.mateone.domain.billing.BillingRefundRequest;
import vip.mate.mateone.domain.billing.BillingSubscription;
import vip.mate.mateone.domain.billing.BillingTaxInvoice;
import vip.mate.mateone.infrastructure.persistence.mapper.BillingGiftCardMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BillingOrderMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BillingRefundRequestMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BillingSubscriptionMapper;
import vip.mate.mateone.infrastructure.persistence.mapper.BillingTaxInvoiceMapper;
import vip.mate.mateone.infrastructure.persistence.po.BillingGiftCardPO;
import vip.mate.mateone.infrastructure.persistence.po.BillingOrderPO;
import vip.mate.mateone.infrastructure.persistence.po.BillingRefundRequestPO;
import vip.mate.mateone.infrastructure.persistence.po.BillingSubscriptionPO;
import vip.mate.mateone.infrastructure.persistence.po.BillingTaxInvoicePO;

import java.util.List;
import java.util.Optional;

@Repository
public class BillingCommerceRepositoryAdapter implements BillingCommerceRepository {

    private final BillingOrderMapper orderMapper;
    private final BillingSubscriptionMapper subMapper;
    private final BillingRefundRequestMapper refundMapper;
    private final BillingTaxInvoiceMapper invoiceMapper;
    private final BillingGiftCardMapper giftCardMapper;

    public BillingCommerceRepositoryAdapter(
            BillingOrderMapper orderMapper,
            BillingSubscriptionMapper subMapper,
            BillingRefundRequestMapper refundMapper,
            BillingTaxInvoiceMapper invoiceMapper,
            BillingGiftCardMapper giftCardMapper
    ) {
        this.orderMapper = orderMapper;
        this.subMapper = subMapper;
        this.refundMapper = refundMapper;
        this.invoiceMapper = invoiceMapper;
        this.giftCardMapper = giftCardMapper;
    }

    @Override
    public BillingOrder saveOrder(BillingOrder order) {
        BillingOrderPO po = toOrderPO(order);
        if (orderMapper.selectById(order.id()) == null) {
            orderMapper.insert(po);
        } else {
            orderMapper.updateById(po);
        }
        return order;
    }

    @Override
    public Optional<BillingOrder> findOrderById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(orderMapper.selectById(id.trim())).map(BillingCommerceRepositoryAdapter::toOrderDomain);
    }

    @Override
    public Optional<BillingOrder> findOrderByIdempotencyKey(String accountId, String idempotencyKey) {
        if (accountId == null || idempotencyKey == null) return Optional.empty();
        BillingOrderPO po = orderMapper.selectOne(new LambdaQueryWrapper<BillingOrderPO>()
                .eq(BillingOrderPO::getAccountId, accountId)
                .eq(BillingOrderPO::getIdempotencyKey, idempotencyKey)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(BillingCommerceRepositoryAdapter::toOrderDomain);
    }

    @Override
    public List<BillingOrder> findOrdersByAccountId(String accountId, int limit) {
        int lim = Math.max(1, Math.min(limit, 200));
        return orderMapper.selectList(new LambdaQueryWrapper<BillingOrderPO>()
                        .eq(BillingOrderPO::getAccountId, accountId)
                        .orderByDesc(BillingOrderPO::getCreatedAt)
                        .last("LIMIT " + lim))
                .stream()
                .map(BillingCommerceRepositoryAdapter::toOrderDomain)
                .toList();
    }

    @Override
    public BillingSubscription saveSubscription(BillingSubscription sub) {
        BillingSubscriptionPO po = toSubPO(sub);
        if (subMapper.selectById(sub.id()) == null) {
            subMapper.insert(po);
        } else {
            subMapper.updateById(po);
        }
        return sub;
    }

    @Override
    public Optional<BillingSubscription> findSubscriptionById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(subMapper.selectById(id.trim())).map(BillingCommerceRepositoryAdapter::toSubDomain);
    }

    @Override
    public Optional<BillingSubscription> findLatestSubscriptionByAccountId(String accountId) {
        BillingSubscriptionPO po = subMapper.selectOne(new LambdaQueryWrapper<BillingSubscriptionPO>()
                .eq(BillingSubscriptionPO::getAccountId, accountId)
                .orderByDesc(BillingSubscriptionPO::getCreatedAt)
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(BillingCommerceRepositoryAdapter::toSubDomain);
    }

    @Override
    public BillingRefundRequest saveRefundRequest(BillingRefundRequest request) {
        BillingRefundRequestPO po = toRefundPO(request);
        if (refundMapper.selectById(request.id()) == null) {
            refundMapper.insert(po);
        } else {
            refundMapper.updateById(po);
        }
        return request;
    }

    @Override
    public Optional<BillingRefundRequest> findRefundRequestById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(refundMapper.selectById(id.trim())).map(BillingCommerceRepositoryAdapter::toRefundDomain);
    }

    @Override
    public List<BillingRefundRequest> findRefundRequestsByOrderId(String orderId) {
        return refundMapper.selectList(new LambdaQueryWrapper<BillingRefundRequestPO>()
                        .eq(BillingRefundRequestPO::getOrderId, orderId)
                        .orderByDesc(BillingRefundRequestPO::getCreatedAt))
                .stream()
                .map(BillingCommerceRepositoryAdapter::toRefundDomain)
                .toList();
    }

    @Override
    public List<BillingRefundRequest> findRefundRequestsByAccountId(String accountId) {
        return refundMapper.selectList(new LambdaQueryWrapper<BillingRefundRequestPO>()
                        .eq(BillingRefundRequestPO::getAccountId, accountId)
                        .orderByDesc(BillingRefundRequestPO::getCreatedAt))
                .stream()
                .map(BillingCommerceRepositoryAdapter::toRefundDomain)
                .toList();
    }

    @Override
    public List<BillingRefundRequest> findAllRefundRequests() {
        return refundMapper.selectList(new LambdaQueryWrapper<BillingRefundRequestPO>()
                        .orderByDesc(BillingRefundRequestPO::getCreatedAt))
                .stream()
                .map(BillingCommerceRepositoryAdapter::toRefundDomain)
                .toList();
    }

    @Override
    public BillingTaxInvoice saveTaxInvoice(BillingTaxInvoice invoice) {
        BillingTaxInvoicePO po = toInvoicePO(invoice);
        if (invoiceMapper.selectById(invoice.id()) == null) {
            invoiceMapper.insert(po);
        } else {
            invoiceMapper.updateById(po);
        }
        return invoice;
    }

    @Override
    public Optional<BillingTaxInvoice> findTaxInvoiceById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(invoiceMapper.selectById(id.trim())).map(BillingCommerceRepositoryAdapter::toInvoiceDomain);
    }

    @Override
    public List<BillingTaxInvoice> findTaxInvoicesByOrderId(String orderId) {
        return invoiceMapper.selectList(new LambdaQueryWrapper<BillingTaxInvoicePO>()
                        .eq(BillingTaxInvoicePO::getOrderId, orderId)
                        .orderByDesc(BillingTaxInvoicePO::getCreatedAt))
                .stream()
                .map(BillingCommerceRepositoryAdapter::toInvoiceDomain)
                .toList();
    }

    @Override
    public List<BillingTaxInvoice> findTaxInvoicesByAccountId(String accountId) {
        return invoiceMapper.selectList(new LambdaQueryWrapper<BillingTaxInvoicePO>()
                        .eq(BillingTaxInvoicePO::getAccountId, accountId)
                        .orderByDesc(BillingTaxInvoicePO::getCreatedAt))
                .stream()
                .map(BillingCommerceRepositoryAdapter::toInvoiceDomain)
                .toList();
    }

    @Override
    public BillingGiftCard saveGiftCard(BillingGiftCard card) {
        BillingGiftCardPO po = toGiftCardPO(card);
        if (giftCardMapper.selectById(card.id()) == null) {
            giftCardMapper.insert(po);
        } else {
            giftCardMapper.updateById(po);
        }
        return card;
    }

    @Override
    public Optional<BillingGiftCard> findGiftCardById(String id) {
        if (id == null || id.isBlank()) return Optional.empty();
        return Optional.ofNullable(giftCardMapper.selectById(id.trim())).map(BillingCommerceRepositoryAdapter::toGiftCardDomain);
    }

    @Override
    public Optional<BillingGiftCard> findGiftCardByCodeHash(String codeHash) {
        if (codeHash == null || codeHash.isBlank()) return Optional.empty();
        BillingGiftCardPO po = giftCardMapper.selectOne(new LambdaQueryWrapper<BillingGiftCardPO>()
                .eq(BillingGiftCardPO::getCodeHash, codeHash.trim())
                .last("LIMIT 1"));
        return Optional.ofNullable(po).map(BillingCommerceRepositoryAdapter::toGiftCardDomain);
    }

    @Override
    public List<BillingGiftCard> findAllGiftCards() {
        return giftCardMapper.selectList(new LambdaQueryWrapper<BillingGiftCardPO>()
                        .orderByDesc(BillingGiftCardPO::getCreatedAt))
                .stream()
                .map(BillingCommerceRepositoryAdapter::toGiftCardDomain)
                .toList();
    }

    private static BillingOrderPO toOrderPO(BillingOrder o) {
        BillingOrderPO po = new BillingOrderPO();
        po.setId(o.id());
        po.setAccountId(o.accountId());
        po.setOrderType(o.orderType());
        po.setOfferCode(o.offerCode());
        po.setPurchaseOptionId(o.purchaseOptionId());
        po.setIdempotencyKey(o.idempotencyKey());
        po.setAmountUsdMicros(o.amountUsdMicros());
        po.setCurrency(o.currency());
        po.setStatus(o.status());
        po.setPaymentProvider(o.paymentProvider());
        po.setExternalOrderId(o.externalOrderId());
        po.setCheckoutUrl(o.checkoutUrl());
        po.setMetadataJson(o.metadataJson());
        po.setPaidAt(o.paidAt());
        po.setExpiresAt(o.expiresAt());
        po.setCreatedAt(o.createdAt());
        po.setUpdatedAt(o.updatedAt());
        return po;
    }

    private static BillingOrder toOrderDomain(BillingOrderPO po) {
        return new BillingOrder(
                po.getId(), po.getAccountId(), po.getOrderType(), po.getOfferCode(),
                po.getPurchaseOptionId(), po.getIdempotencyKey(), po.getAmountUsdMicros(),
                po.getCurrency(), po.getStatus(), po.getPaymentProvider(), po.getExternalOrderId(),
                po.getCheckoutUrl(), po.getMetadataJson(), po.getPaidAt(), po.getExpiresAt(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }

    private static BillingSubscriptionPO toSubPO(BillingSubscription s) {
        BillingSubscriptionPO po = new BillingSubscriptionPO();
        po.setId(s.id());
        po.setAccountId(s.accountId());
        po.setPlanCode(s.planCode());
        po.setPlanTier(s.planTier());
        po.setStatus(s.status());
        po.setBillingCycle(s.billingCycle());
        po.setMonthlyGrantUsdMicros(s.monthlyGrantUsdMicros());
        po.setCurrentPeriodStart(s.currentPeriodStart());
        po.setCurrentPeriodEnd(s.currentPeriodEnd());
        po.setCancelAtPeriodEnd(s.cancelAtPeriodEnd());
        po.setPendingPlanCode(s.pendingPlanCode());
        po.setCreatedAt(s.createdAt());
        po.setUpdatedAt(s.updatedAt());
        return po;
    }

    private static BillingSubscription toSubDomain(BillingSubscriptionPO po) {
        return new BillingSubscription(
                po.getId(), po.getAccountId(), po.getPlanCode(), po.getPlanTier(), po.getStatus(),
                po.getBillingCycle(), po.getMonthlyGrantUsdMicros(), po.getCurrentPeriodStart(),
                po.getCurrentPeriodEnd(), po.isCancelAtPeriodEnd(), po.getPendingPlanCode(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }

    private static BillingRefundRequestPO toRefundPO(BillingRefundRequest r) {
        BillingRefundRequestPO po = new BillingRefundRequestPO();
        po.setId(r.id());
        po.setOrderId(r.orderId());
        po.setAccountId(r.accountId());
        po.setAmountUsdMicros(r.amountUsdMicros());
        po.setReason(r.reason());
        po.setStatus(r.status());
        po.setReviewedBy(r.reviewedBy());
        po.setReviewNote(r.reviewNote());
        po.setCreatedAt(r.createdAt());
        po.setUpdatedAt(r.updatedAt());
        return po;
    }

    private static BillingRefundRequest toRefundDomain(BillingRefundRequestPO po) {
        return new BillingRefundRequest(
                po.getId(), po.getOrderId(), po.getAccountId(), po.getAmountUsdMicros(),
                po.getReason(), po.getStatus(), po.getReviewedBy(), po.getReviewNote(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }

    private static BillingTaxInvoicePO toInvoicePO(BillingTaxInvoice i) {
        BillingTaxInvoicePO po = new BillingTaxInvoicePO();
        po.setId(i.id());
        po.setOrderId(i.orderId());
        po.setAccountId(i.accountId());
        po.setInvoiceType(i.invoiceType());
        po.setTitle(i.title());
        po.setTaxId(i.taxId());
        po.setCompanyAddress(i.companyAddress());
        po.setContactName(i.contactName());
        po.setContactPhone(i.contactPhone());
        po.setContactEmail(i.contactEmail());
        po.setAmountUsdMicros(i.amountUsdMicros());
        po.setStatus(i.status());
        po.setInvoiceNo(i.invoiceNo());
        po.setDownloadUrl(i.downloadUrl());
        po.setCreatedAt(i.createdAt());
        po.setUpdatedAt(i.updatedAt());
        return po;
    }

    private static BillingTaxInvoice toInvoiceDomain(BillingTaxInvoicePO po) {
        return new BillingTaxInvoice(
                po.getId(), po.getOrderId(), po.getAccountId(), po.getInvoiceType(),
                po.getTitle(), po.getTaxId(), po.getCompanyAddress(), po.getContactName(),
                po.getContactPhone(), po.getContactEmail(), po.getAmountUsdMicros(),
                po.getStatus(), po.getInvoiceNo(), po.getDownloadUrl(),
                po.getCreatedAt(), po.getUpdatedAt()
        );
    }

    private static BillingGiftCardPO toGiftCardPO(BillingGiftCard c) {
        BillingGiftCardPO po = new BillingGiftCardPO();
        po.setId(c.id());
        po.setCodeHash(c.codeHash());
        po.setCodePreview(c.codePreview());
        po.setFaceCode(c.faceCode());
        po.setAmountUsdMicros(c.amountUsdMicros());
        po.setPurchaserAccountId(c.purchaserAccountId());
        po.setRedeemedByAccountId(c.redeemedByAccountId());
        po.setSenderName(c.senderName());
        po.setMessage(c.message());
        po.setStatus(c.status());
        po.setRedeemedAt(c.redeemedAt());
        po.setExpiresAt(c.expiresAt());
        po.setCreatedAt(c.createdAt());
        return po;
    }

    private static BillingGiftCard toGiftCardDomain(BillingGiftCardPO po) {
        return new BillingGiftCard(
                po.getId(), po.getCodeHash(), po.getCodePreview(), po.getFaceCode(),
                po.getAmountUsdMicros(), po.getPurchaserAccountId(), po.getRedeemedByAccountId(),
                po.getSenderName(), po.getMessage(), po.getStatus(), po.getRedeemedAt(),
                po.getExpiresAt(), po.getCreatedAt()
        );
    }
}
