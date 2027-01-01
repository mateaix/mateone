package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("billing_subscriptions")
public class BillingSubscriptionPO {

    @TableId(type = IdType.INPUT)
    private String id;
    private String accountId;
    private String planCode;
    private String planTier;
    private String status;
    private String billingCycle;
    private long monthlyGrantUsdMicros;
    private long currentPeriodStart;
    private long currentPeriodEnd;
    private boolean cancelAtPeriodEnd;
    private String pendingPlanCode;
    private long createdAt;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getPlanCode() { return planCode; }
    public void setPlanCode(String planCode) { this.planCode = planCode; }
    public String getPlanTier() { return planTier; }
    public void setPlanTier(String planTier) { this.planTier = planTier; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getBillingCycle() { return billingCycle; }
    public void setBillingCycle(String billingCycle) { this.billingCycle = billingCycle; }
    public long getMonthlyGrantUsdMicros() { return monthlyGrantUsdMicros; }
    public void setMonthlyGrantUsdMicros(long monthlyGrantUsdMicros) { this.monthlyGrantUsdMicros = monthlyGrantUsdMicros; }
    public long getCurrentPeriodStart() { return currentPeriodStart; }
    public void setCurrentPeriodStart(long currentPeriodStart) { this.currentPeriodStart = currentPeriodStart; }
    public long getCurrentPeriodEnd() { return currentPeriodEnd; }
    public void setCurrentPeriodEnd(long currentPeriodEnd) { this.currentPeriodEnd = currentPeriodEnd; }
    public boolean isCancelAtPeriodEnd() { return cancelAtPeriodEnd; }
    public void setCancelAtPeriodEnd(boolean cancelAtPeriodEnd) { this.cancelAtPeriodEnd = cancelAtPeriodEnd; }
    public String getPendingPlanCode() { return pendingPlanCode; }
    public void setPendingPlanCode(String pendingPlanCode) { this.pendingPlanCode = pendingPlanCode; }
    public long getCreatedAt() { return createdAt; }
    public void setCreatedAt(long createdAt) { this.createdAt = createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
