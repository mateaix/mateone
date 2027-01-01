package vip.mate.mateone.application.ops;

import vip.mate.mateone.application.modelaccess.SaasBillingApplicationService;
import vip.mate.mateone.application.security.AuditApplicationService;
import vip.mate.mateone.domain.modelaccess.AccountWallet;
import vip.mate.mateone.domain.modelaccess.BillingRepository;
import vip.mate.mateone.domain.modelaccess.CreditLedgerEntry;
import vip.mate.mateone.domain.ops.ClientDiagnosticReport;
import vip.mate.mateone.domain.ops.CloudOpsRepository;
import vip.mate.mateone.domain.ops.CloudTelemetryEvent;
import vip.mate.mateone.domain.ops.CloudToolUsageLog;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public class CloudOpsApplicationService {

    private static final Set<String> VALID_CATEGORIES = Set.of("bug", "feature", "crash", "billing", "performance");
    private static final Set<String> VALID_SEVERITIES = Set.of("low", "medium", "high", "critical");
    private static final Set<String> VALID_REPORT_STATUSES = Set.of("open", "triaged", "resolved", "closed");
    private static final int MAX_DIAGNOSTICS_CHARS = 65_536;
    private static final int MAX_TELEMETRY_BATCH = 100;

    private record ToolPricing(int freeDailyUnits, long unitCostUsdMicros) {
    }

    private static final Map<String, ToolPricing> TOOL_PRICING = Map.of(
            "web_search", new ToolPricing(50, 2_000L),
            "web_fetch", new ToolPricing(100, 1_000L),
            "sandbox_exec", new ToolPricing(20, 10_000L),
            "image_gen", new ToolPricing(5, 40_000L),
            "ocr", new ToolPricing(30, 5_000L),
            "speech", new ToolPricing(30, 8_000L)
    );

    public record SubmitReportCommand(
            String category,
            String severity,
            String appVersion,
            String platform,
            String title,
            String description,
            String diagnosticsJson
    ) {
    }

    public record TriageReportCommand(
            String status,
            String resolutionNote
    ) {
    }

    public record TelemetryEventItem(
            String deviceId,
            String appVersion,
            String platform,
            String eventName,
            Boolean success,
            Long latencyMs,
            String metadataJson
    ) {
    }

    public record TelemetryIngestResult(int accepted) {
    }

    public record TelemetrySummaryView(
            String tenantId,
            int lookbackHours,
            long totalEvents,
            long errorCount,
            double errorRate,
            long avgLatencyMs,
            Map<String, Long> eventBreakdown,
            Map<String, Long> versionBreakdown
    ) {
    }

    public record MeterToolCommand(
            String toolName,
            Integer units
    ) {
    }

    public record ToolMeterResult(
            CloudToolUsageLog usageLog,
            boolean deduplicated,
            int remainingFreeUnitsToday,
            long walletBalanceUsdMicros
    ) {
    }

    public record ToolQuotaItem(
            String toolName,
            int freeDailyUnits,
            long unitCostUsdMicros,
            int usedUnitsToday,
            int totalUnits,
            long totalBilledUsdMicros
    ) {
    }

    public record ToolUsageSummaryView(
            long walletBalanceUsdMicros,
            List<ToolQuotaItem> tools
    ) {
    }

    private final CloudOpsRepository opsRepo;
    private final BillingRepository billingRepo;
    private final SaasBillingApplicationService saasBilling;
    private final AuditApplicationService auditService;

    public CloudOpsApplicationService(
            CloudOpsRepository opsRepo,
            BillingRepository billingRepo,
            SaasBillingApplicationService saasBilling,
            AuditApplicationService auditService
    ) {
        this.opsRepo = opsRepo;
        this.billingRepo = billingRepo;
        this.saasBilling = saasBilling;
        this.auditService = auditService;
    }

    public ClientDiagnosticReport submitDiagnosticReport(
            String accountId,
            String tenantId,
            SubmitReportCommand cmd
    ) {
        if (cmd == null || isBlank(cmd.title()) || isBlank(cmd.description())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.feedback.invalid",
                    "title and description are required"
            );
        }
        String category = isBlank(cmd.category()) ? "bug" : cmd.category().trim().toLowerCase(Locale.ROOT);
        if (!VALID_CATEGORIES.contains(category)) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.feedback.category_invalid",
                    "Unsupported feedback category: " + category
            );
        }
        String severity = isBlank(cmd.severity()) ? "medium" : cmd.severity().trim().toLowerCase(Locale.ROOT);
        if (!VALID_SEVERITIES.contains(severity)) {
            severity = "medium";
        }
        String diagnostics = trimToNull(cmd.diagnosticsJson());
        if (diagnostics != null && diagnostics.length() > MAX_DIAGNOSTICS_CHARS) {
            diagnostics = diagnostics.substring(0, MAX_DIAGNOSTICS_CHARS);
        }
        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();
        long now = Instant.now().toEpochMilli();
        String id = "rep_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        ClientDiagnosticReport saved = opsRepo.saveDiagnosticReport(new ClientDiagnosticReport(
                id,
                accountId,
                effectiveTenant,
                category,
                severity,
                trimToNull(cmd.appVersion()),
                trimToNull(cmd.platform()),
                cmd.title().trim(),
                cmd.description().trim(),
                diagnostics,
                "open",
                null,
                now,
                now
        ));
        recordAudit(accountId, effectiveTenant, "feedback.report.submitted", saved.id(), "success",
                "{\"category\":\"" + category + "\",\"severity\":\"" + severity + "\"}");
        return saved;
    }

    public List<ClientDiagnosticReport> listMyReports(String accountId, int limit) {
        return opsRepo.findDiagnosticReportsByAccount(accountId, limit <= 0 ? 50 : limit);
    }

    public ClientDiagnosticReport triageReport(
            String adminAccountId,
            String reportId,
            TriageReportCommand cmd
    ) {
        ClientDiagnosticReport existing = opsRepo.findDiagnosticReportById(reportId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.messageKey(), "Diagnostic report not found"));
        String status = (cmd == null || isBlank(cmd.status())) ? "triaged" : cmd.status().trim().toLowerCase(Locale.ROOT);
        if (!VALID_REPORT_STATUSES.contains(status)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.feedback.status_invalid", "Invalid report status: " + status);
        }
        long now = Instant.now().toEpochMilli();
        ClientDiagnosticReport updated = opsRepo.saveDiagnosticReport(new ClientDiagnosticReport(
                existing.id(),
                existing.accountId(),
                existing.tenantId(),
                existing.category(),
                existing.severity(),
                existing.appVersion(),
                existing.platform(),
                existing.title(),
                existing.description(),
                existing.diagnosticsJson(),
                status,
                cmd != null ? trimToNull(cmd.resolutionNote()) : existing.resolutionNote(),
                existing.createdAt(),
                now
        ));
        recordAudit(adminAccountId, existing.tenantId(), "feedback.report.triaged", updated.id(), "success",
                "{\"status\":\"" + status + "\"}");
        return updated;
    }

    public TelemetryIngestResult ingestTelemetryBatch(
            String accountId,
            String tenantId,
            List<TelemetryEventItem> events
    ) {
        if (events == null || events.isEmpty()) {
            return new TelemetryIngestResult(0);
        }
        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();
        long now = Instant.now().toEpochMilli();
        int count = 0;
        for (TelemetryEventItem item : events) {
            if (count >= MAX_TELEMETRY_BATCH) {
                break;
            }
            if (item == null || isBlank(item.eventName())) {
                continue;
            }
            String id = "tel_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
            long latency = (item.latencyMs() == null || item.latencyMs() < 0L) ? 0L : item.latencyMs();
            opsRepo.saveTelemetryEvent(new CloudTelemetryEvent(
                    id,
                    accountId,
                    effectiveTenant,
                    trimToNull(item.deviceId()),
                    trimToNull(item.appVersion()),
                    trimToNull(item.platform()),
                    item.eventName().trim(),
                    item.success() == null || item.success(),
                    latency,
                    trimToNull(item.metadataJson()),
                    now
            ));
            count++;
        }
        return new TelemetryIngestResult(count);
    }

    public TelemetrySummaryView summarizeTelemetry(String tenantId, int lookbackHours) {
        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();
        int hours = (lookbackHours <= 0) ? 24 : Math.min(lookbackHours, 24 * 30);
        long since = Instant.now().toEpochMilli() - hours * 3_600_000L;
        List<CloudTelemetryEvent> events = opsRepo.findTelemetryEventsSince(effectiveTenant, since, 2000);

        long total = events.size();
        long errors = 0L;
        long latencySum = 0L;
        Map<String, Long> eventCounts = new LinkedHashMap<>();
        Map<String, Long> versionCounts = new LinkedHashMap<>();
        for (CloudTelemetryEvent ev : events) {
            if (!ev.success()) {
                errors++;
            }
            latencySum += ev.latencyMs();
            eventCounts.merge(ev.eventName(), 1L, Long::sum);
            String ver = isBlank(ev.appVersion()) ? "unknown" : ev.appVersion();
            versionCounts.merge(ver, 1L, Long::sum);
        }
        double errorRate = total == 0 ? 0.0 : ((double) errors / (double) total);
        long avgLatency = total == 0 ? 0L : (latencySum / total);
        return new TelemetrySummaryView(
                effectiveTenant, hours, total, errors, errorRate, avgLatency, eventCounts, versionCounts
        );
    }

    public synchronized ToolMeterResult meterCloudTool(
            String accountId,
            String tenantId,
            String idempotencyKey,
            MeterToolCommand cmd
    ) {
        if (cmd == null || isBlank(cmd.toolName())) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.cloud_tools.invalid", "toolName is required");
        }
        String toolName = cmd.toolName().trim().toLowerCase(Locale.ROOT);
        ToolPricing pricing = TOOL_PRICING.get(toolName);
        if (pricing == null) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.cloud_tools.unsupported",
                    "Unsupported cloud tool: " + toolName
            );
        }
        int units = cmd.units() == null ? 1 : cmd.units();
        if (units < 1 || units > 1000) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.cloud_tools.units_invalid",
                    "units must be between 1 and 1000"
            );
        }

        String normIdem = trimToNull(idempotencyKey);
        long startOfUtcDay = LocalDate.now(ZoneOffset.UTC)
                .atStartOfDay()
                .toInstant(ZoneOffset.UTC)
                .toEpochMilli();

        if (normIdem != null) {
            Optional<CloudToolUsageLog> dupOpt = opsRepo.findToolUsageByIdempotencyKey(accountId, normIdem);
            if (dupOpt.isPresent()) {
                AccountWallet w = saasBilling.getOrCreateWallet(accountId);
                int usedToday = sumUnits(opsRepo.findToolUsageSince(accountId, toolName, startOfUtcDay));
                int remaining = Math.max(0, pricing.freeDailyUnits() - usedToday);
                return new ToolMeterResult(dupOpt.get(), true, remaining, w.balanceUsdMicros());
            }
        }

        int usedToday = sumUnits(opsRepo.findToolUsageSince(accountId, toolName, startOfUtcDay));
        int freeAvailable = Math.max(0, pricing.freeDailyUnits() - usedToday);
        int freeCovered = Math.min(units, freeAvailable);
        int billableUnits = units - freeCovered;
        long billableCost = billableUnits * pricing.unitCostUsdMicros();

        AccountWallet wallet = saasBilling.getOrCreateWallet(accountId);
        long now = Instant.now().toEpochMilli();
        long balanceAfter = wallet.balanceUsdMicros();
        if (billableCost > 0L) {
            if (!saasBilling.tryReserveCredits(accountId, billableCost)) {
                throw new DomainException(
                        ErrorCode.FORBIDDEN,
                        "INSUFFICIENT_CREDITS",
                        "Insufficient MateOne AI Cloud credits. Please recharge or switch to a local tool."
                );
            }
            balanceAfter = billingRepo.atomicSettleDebit(accountId, billableCost, billableCost, now);
            billingRepo.saveLedgerEntry(new CreditLedgerEntry(
                    "led_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                    accountId,
                    "cloud_tool",
                    -billableCost,
                    balanceAfter,
                    "cloud_tool",
                    toolName,
                    0L,
                    0L,
                    "Cloud tool " + toolName + " x" + billableUnits + " billable units",
                    now
            ));
        }

        String effectiveTenant = isBlank(tenantId) ? "org-default" : tenantId.trim();
        String logId = "ctu_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        CloudToolUsageLog saved = opsRepo.saveToolUsage(new CloudToolUsageLog(
                logId,
                accountId,
                effectiveTenant,
                toolName,
                normIdem,
                units,
                billableCost,
                billableCost == 0L,
                "completed",
                now
        ));
        int remainingFree = Math.max(0, pricing.freeDailyUnits() - (usedToday + units));
        return new ToolMeterResult(saved, false, remainingFree, balanceAfter);
    }

    public ToolUsageSummaryView getToolUsageSummary(String accountId) {
        AccountWallet wallet = saasBilling.getOrCreateWallet(accountId);
        long startOfUtcDay = LocalDate.now(ZoneOffset.UTC)
                .atStartOfDay()
                .toInstant(ZoneOffset.UTC)
                .toEpochMilli();
        List<CloudToolUsageLog> allLogs = opsRepo.findToolUsageByAccount(accountId, 500);

        Map<String, Integer> todayUnitsMap = new LinkedHashMap<>();
        Map<String, Integer> totalUnitsMap = new LinkedHashMap<>();
        Map<String, Long> totalBilledMap = new LinkedHashMap<>();
        for (CloudToolUsageLog l : allLogs) {
            totalUnitsMap.merge(l.toolName(), l.units(), Integer::sum);
            totalBilledMap.merge(l.toolName(), l.billableCostUsdMicros(), Long::sum);
            if (l.createdAt() >= startOfUtcDay) {
                todayUnitsMap.merge(l.toolName(), l.units(), Integer::sum);
            }
        }
        List<ToolQuotaItem> items = TOOL_PRICING.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(e -> new ToolQuotaItem(
                        e.getKey(),
                        e.getValue().freeDailyUnits(),
                        e.getValue().unitCostUsdMicros(),
                        todayUnitsMap.getOrDefault(e.getKey(), 0),
                        totalUnitsMap.getOrDefault(e.getKey(), 0),
                        totalBilledMap.getOrDefault(e.getKey(), 0L)
                ))
                .toList();
        return new ToolUsageSummaryView(wallet.balanceUsdMicros(), items);
    }

    private void recordAudit(String actorId, String tenantId, String action, String resourceId, String outcome, String detailJson) {
        if (auditService == null) return;
        try {
            auditService.appendLog(actorId, new AuditApplicationService.AppendAuditCommand(
                    tenantId, action, "ops", resourceId, outcome, detailJson
            ));
        } catch (Exception ignored) {
            // Non-blocking audit
        }
    }

    private static int sumUnits(List<CloudToolUsageLog> logs) {
        int total = 0;
        for (CloudToolUsageLog l : logs) {
            total += l.units();
        }
        return total;
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String trimToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }
}
