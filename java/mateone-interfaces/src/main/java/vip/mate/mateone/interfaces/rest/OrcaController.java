package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.orca.OrcaApplicationService;
import vip.mate.mateone.domain.orca.OrcaSavedTeam;
import vip.mate.mateone.domain.orca.OrcaTeam;
import vip.mate.mateone.domain.orca.ReviewStartReceipt;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/orca")
public class OrcaController {

    public record UpdateTeamStatusRequest(String status) {
    }

    private final OrcaApplicationService orcaService;

    public OrcaController(OrcaApplicationService orcaService) {
        this.orcaService = orcaService;
    }

    @GetMapping("/teams")
    public ApiResponse<List<OrcaTeam>> listTeams(
            @RequestParam(value = "sessionId", required = false) String sessionId
    ) {
        return ApiResponse.ok(orcaService.listTeams(AuthContext.requireAccountId(), sessionId));
    }

    @PostMapping("/teams")
    public ApiResponse<OrcaTeam> createTeam(@RequestBody OrcaApplicationService.CreateTeamCommand cmd) {
        return ApiResponse.ok(orcaService.createTeam(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/teams/{teamId}")
    public ApiResponse<OrcaApplicationService.OrcaTeamDetailView> getTeam(@PathVariable("teamId") String teamId) {
        return ApiResponse.ok(orcaService.getTeamWithWorkers(AuthContext.requireAccountId(), teamId));
    }

    @PatchMapping("/teams/{teamId}/status")
    public ApiResponse<OrcaTeam> updateTeamStatus(
            @PathVariable("teamId") String teamId,
            @RequestBody UpdateTeamStatusRequest req
    ) {
        return ApiResponse.ok(orcaService.updateTeamStatus(
                AuthContext.requireAccountId(), teamId, req != null ? req.status() : null
        ));
    }

    @PostMapping("/teams/{teamId}/workers")
    public ApiResponse<OrcaApplicationService.OrcaWorkerView> addWorker(
            @PathVariable("teamId") String teamId,
            @RequestBody OrcaApplicationService.AddWorkerCommand cmd
    ) {
        return ApiResponse.ok(orcaService.addWorker(AuthContext.requireAccountId(), teamId, cmd));
    }

    @PostMapping("/teams/{teamId}/workers/{workerId}/report")
    public ApiResponse<OrcaApplicationService.OrcaWorkerView> submitReport(
            @PathVariable("teamId") String teamId,
            @PathVariable("workerId") String workerId,
            @RequestBody OrcaApplicationService.SubmitReportCommand cmd
    ) {
        return ApiResponse.ok(orcaService.submitWorkerReport(AuthContext.requireAccountId(), teamId, workerId, cmd));
    }

    @PostMapping("/teams/{teamId}/workers/{workerId}/ack")
    public ApiResponse<OrcaApplicationService.OrcaWorkerView> acknowledgeAttention(
            @PathVariable("teamId") String teamId,
            @PathVariable("workerId") String workerId
    ) {
        return ApiResponse.ok(orcaService.acknowledgeWorkerAttention(AuthContext.requireAccountId(), teamId, workerId));
    }

    @PostMapping("/review-receipts")
    public ApiResponse<ReviewStartReceipt> recordReviewStartReceipt(
            @RequestBody OrcaApplicationService.RecordReviewReceiptCommand cmd
    ) {
        return ApiResponse.ok(orcaService.recordReviewStartReceipt(cmd));
    }

    @GetMapping("/review-receipts")
    public ApiResponse<List<ReviewStartReceipt>> listReviewStartReceipts(
            @RequestParam("sessionId") String sessionId
    ) {
        return ApiResponse.ok(orcaService.listReviewStartReceipts(sessionId));
    }

    @GetMapping("/saved-teams")
    public ApiResponse<List<OrcaSavedTeam>> listSavedTeams() {
        return ApiResponse.ok(orcaService.listSavedTeams(AuthContext.requireAccountId()));
    }

    @PostMapping("/saved-teams")
    public ApiResponse<OrcaSavedTeam> createSavedTeam(@RequestBody OrcaApplicationService.CreateSavedTeamCommand cmd) {
        return ApiResponse.ok(orcaService.createSavedTeam(AuthContext.requireAccountId(), cmd));
    }

    @PostMapping("/saved-teams/{id}/launch")
    public ApiResponse<OrcaApplicationService.OrcaTeamDetailView> launchSavedTeam(
            @PathVariable("id") String id,
            @RequestBody(required = false) OrcaApplicationService.LaunchSavedTeamCommand cmd
    ) {
        return ApiResponse.ok(orcaService.launchSavedTeam(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/saved-teams/{id}")
    public ApiResponse<Void> deleteSavedTeam(@PathVariable("id") String id) {
        orcaService.deleteSavedTeam(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }
}
