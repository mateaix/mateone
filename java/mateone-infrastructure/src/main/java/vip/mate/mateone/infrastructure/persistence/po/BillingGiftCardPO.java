package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("billing_gift_cards")
public class BillingGiftCardPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String codeHash;
    private String codePreview;
    private String faceCode;
    private long amountUsdMicros;
    private String purchaserAccountId;
    private String redeemedByAccountId;
    private String senderName;
    private String message;
    private String status;
    private Long redeemedAt;
    private Long expiresAt;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getCodeHash() { return codeHash; }
    public void setCodeHash(String codeHash) { this.codeHash = codeHash; }
    public String getCodePreview() { return codePreview; }
    public void setCodePreview(String codePreview) { this.codePreview = codePreview; }
    public String getFaceCode() { return faceCode; }
    public void setFaceCode(String faceCode) { this.faceCode = faceCode; }
    public long getAmountUsdMicros() { return amountUsdMicros; }
    public void setAmountUsdMicros(long amountUsdMicros) { this.amountUsdMicros = amountUsdMicros; }
    public String getPurchaserAccountId() { return purchaserAccountId; }
    public void setPurchaserAccountId(String purchaserAccountId) { this.purchaserAccountId = purchaserAccountId; }
    public String getRedeemedByAccountId() { return redeemedByAccountId; }
    public void setRedeemedByAccountId(String redeemedByAccountId) { this.redeemedByAccountId = redeemedByAccountId; }
    public String getSenderName() { return senderName; }
    public void setSenderName(String senderName) { this.senderName = senderName; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Long getRedeemedAt() { return redeemedAt; }
    public void setRedeemedAt(Long redeemedAt) { this.redeemedAt = redeemedAt; }
    public Long getExpiresAt() { return expiresAt; }
    public void setExpiresAt(Long expiresAt) { this.expiresAt = expiresAt; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
