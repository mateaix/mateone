package vip.mate.mateone.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

@TableName("enterprise_roi_telemetry")
public class EnterpriseRoiTelemetryPO {
    @TableId(type = IdType.INPUT)
    private String id;
    private String tenantId;
    private String accountId;
    private String department;
    private String periodYm;
    private double actualSpendUsd;
    private double baselineSpendUsd;
    private double savedUsd;
    private double cacheHitRatePct;
    private long dlpProtectedEvents;
    private long dlpBlockedEvents;
    private int aiAcceptedSuggestions;
    private int aiTotalSuggestions;
    private long updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getTenantId() { return tenantId; }
    public void setTenantId(String tenantId) { this.tenantId = tenantId; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getDepartment() { return department; }
    public void setDepartment(String department) { this.department = department; }
    public String getPeriodYm() { return periodYm; }
    public void setPeriodYm(String periodYm) { this.periodYm = periodYm; }
    public double getActualSpendUsd() { return actualSpendUsd; }
    public void setActualSpendUsd(double actualSpendUsd) { this.actualSpendUsd = actualSpendUsd; }
    public double getBaselineSpendUsd() { return baselineSpendUsd; }
    public void setBaselineSpendUsd(double baselineSpendUsd) { this.baselineSpendUsd = baselineSpendUsd; }
    public double getSavedUsd() { return savedUsd; }
    public void setSavedUsd(double savedUsd) { this.savedUsd = savedUsd; }
    public double getCacheHitRatePct() { return cacheHitRatePct; }
    public void setCacheHitRatePct(double cacheHitRatePct) { this.cacheHitRatePct = cacheHitRatePct; }
    public long getDlpProtectedEvents() { return dlpProtectedEvents; }
    public void setDlpProtectedEvents(long dlpProtectedEvents) { this.dlpProtectedEvents = dlpProtectedEvents; }
    public long getDlpBlockedEvents() { return dlpBlockedEvents; }
    public void setDlpBlockedEvents(long dlpBlockedEvents) { this.dlpBlockedEvents = dlpBlockedEvents; }
    public int getAiAcceptedSuggestions() { return aiAcceptedSuggestions; }
    public void setAiAcceptedSuggestions(int aiAcceptedSuggestions) { this.aiAcceptedSuggestions = aiAcceptedSuggestions; }
    public int getAiTotalSuggestions() { return aiTotalSuggestions; }
    public void setAiTotalSuggestions(int aiTotalSuggestions) { this.aiTotalSuggestions = aiTotalSuggestions; }
    public long getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(long updatedAt) { this.updatedAt = updatedAt; }
}
