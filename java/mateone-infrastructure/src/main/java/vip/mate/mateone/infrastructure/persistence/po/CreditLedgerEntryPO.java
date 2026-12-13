package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("credit_ledger_entries")
public class CreditLedgerEntryPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String entryType;
    private long amountUsdMicros;
    private long balanceAfterMicros;
    private String providerId;
    private String modelId;
    private long inputTokens;
    private long outputTokens;
    private String description;
    private long createdAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getEntryType() { return entryType; }
    public void setEntryType(String entryType) { this.entryType = entryType; }
    public long getAmountUsdMicros() { return amountUsdMicros; }
    public void setAmountUsdMicros(long amountUsdMicros) { this.amountUsdMicros = amountUsdMicros; }
    public long getBalanceAfterMicros() { return balanceAfterMicros; }
    public void setBalanceAfterMicros(long balanceAfterMicros) { this.balanceAfterMicros = balanceAfterMicros; }
    public String getProviderId() { return providerId; }
    public void setProviderId(String providerId) { this.providerId = providerId; }
    public String getModelId() { return modelId; }
    public void setModelId(String modelId) { this.modelId = modelId; }
    public long getInputTokens() { return inputTokens; }
    public void setInputTokens(long inputTokens) { this.inputTokens = inputTokens; }
    public long getOutputTokens() { return outputTokens; }
    public void setOutputTokens(long outputTokens) { this.outputTokens = outputTokens; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
}
