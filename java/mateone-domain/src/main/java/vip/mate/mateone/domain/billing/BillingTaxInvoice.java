package vip.mate.mateone.domain.billing;

public record BillingTaxInvoice(
        String id,
        String orderId,
        String accountId,
        String invoiceType,
        String title,
        String taxId,
        String companyAddress,
        String contactName,
        String contactPhone,
        String contactEmail,
        long amountUsdMicros,
        String status,
        String invoiceNo,
        String downloadUrl,
        long createdAt,
        long updatedAt
) {
}
