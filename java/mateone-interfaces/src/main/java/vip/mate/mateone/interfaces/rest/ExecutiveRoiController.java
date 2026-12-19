package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.tenant.ExecutiveRoiApplicationService;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

@RestController
@RequestMapping("/api/v1/enterprise/roi")
public class ExecutiveRoiController {

    private final ExecutiveRoiApplicationService roiService;

    public ExecutiveRoiController(ExecutiveRoiApplicationService roiService) {
        this.roiService = roiService;
    }

    @GetMapping("/summary")
    public ApiResponse<ExecutiveRoiApplicationService.ExecutiveRoiSnapshot> getSummary(
            @RequestParam(value = "actualUsd", required = false) Double actualUsd,
            @RequestParam(value = "baselineUsd", required = false) Double baselineUsd,
            @RequestParam(value = "savedUsd", required = false) Double savedUsd,
            @RequestParam(value = "cacheHitRatePct", required = false) Double cacheHitRatePct,
            @RequestParam(value = "dlpHits", required = false) Long dlpHits,
            @RequestParam(value = "dlpBlocked", required = false) Long dlpBlocked
    ) {
        AuthContext.requireAccountId();
        var inputs = ExecutiveRoiApplicationService.LiveFinOpsInputs.safe(
                actualUsd, baselineUsd, savedUsd, cacheHitRatePct, dlpHits, dlpBlocked
        );
        return ApiResponse.ok(roiService.buildSnapshot(inputs));
    }

    @GetMapping("/report")
    public ApiResponse<ExecutiveRoiApplicationService.MarkdownReportExport> exportReport(
            @RequestParam(value = "actualUsd", required = false) Double actualUsd,
            @RequestParam(value = "baselineUsd", required = false) Double baselineUsd,
            @RequestParam(value = "savedUsd", required = false) Double savedUsd,
            @RequestParam(value = "cacheHitRatePct", required = false) Double cacheHitRatePct,
            @RequestParam(value = "dlpHits", required = false) Long dlpHits,
            @RequestParam(value = "dlpBlocked", required = false) Long dlpBlocked
    ) {
        AuthContext.requireAccountId();
        var inputs = ExecutiveRoiApplicationService.LiveFinOpsInputs.safe(
                actualUsd, baselineUsd, savedUsd, cacheHitRatePct, dlpHits, dlpBlocked
        );
        return ApiResponse.ok(roiService.exportMarkdownReport(inputs));
    }
}
