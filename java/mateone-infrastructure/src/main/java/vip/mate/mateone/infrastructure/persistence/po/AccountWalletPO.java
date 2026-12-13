package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("account_wallets")
public class AccountWalletPO {

    @TableId(type = IdType.INPUT)
    private String accountId;
    private String planTier;
    private long balanceUsdMicros;
    private long monthlyGrantUsdMicros;
    private long totalSpentUsdMicros;
    private long totalRechargedUsdMicros;
    private long updatedAt;

    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getPlanTier() { return planTier; }
    public void setPlanTier(String planTier) { this.planTier = planTier; }
    public long getBalanceUsdMicros() { return balanceUsdMicros; }
    public void setBalanceUsdMicros(long balanceUsdMicros) { this.balanceUsdMicros = balanceUsdMicros; }
    public long getMonthlyGrantUsdMicros() { return monthlyGrantUsdMicros; }
    public void setMonthlyGrantUsdMicros(long monthlyGrantUsdMicros) { this.monthlyGrantUsdMicros = monthlyGrantUsdMicros; }
    public long getTotalSpentUsdMicros() { return totalSpentUsdMicros; }
    public void setTotalSpentUsdMicros(long totalSpentUsdMicros) { this.totalSpentUsdMicros = totalSpentUsdMicros; }
    public long getTotalRechargedUsdMicros() { return totalRechargedUsdMicros; }
    public void setTotalRechargedUsdMicros(long totalRechargedUsdMicros) { this.totalRechargedUsdMicros = totalRechargedUsdMicros; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
