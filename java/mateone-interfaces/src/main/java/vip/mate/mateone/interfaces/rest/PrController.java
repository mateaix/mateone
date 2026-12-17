package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.pr.PrFollowupApplicationService;
import vip.mate.mateone.domain.pr.GithubObservation;
import vip.mate.mateone.domain.pr.SessionPrRef;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/prs")
public class PrController {

    private final PrFollowupApplicationService prService;

    public PrController(PrFollowupApplicationService prService) {
        this.prService = prService;
    }

    @GetMapping
    public ApiResponse<List<SessionPrRef>> listPrs(
            @RequestParam(value = "sessionId", required = false) String sessionId
    ) {
        return ApiResponse.ok(prService.listPrs(AuthContext.requireAccountId(), sessionId));
    }

    @PostMapping
    public ApiResponse<SessionPrRef> attachPr(@RequestBody PrFollowupApplicationService.AttachPrCommand cmd) {
        return ApiResponse.ok(prService.attachPr(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/{id}")
    public ApiResponse<PrFollowupApplicationService.PrDetailView> getPr(@PathVariable("id") String id) {
        return ApiResponse.ok(prService.getPrDetails(AuthContext.requireAccountId(), id));
    }

    @PatchMapping("/{id}/status")
    public ApiResponse<SessionPrRef> updateStatus(
            @PathVariable("id") String id,
            @RequestBody PrFollowupApplicationService.UpdatePrStatusCommand cmd
    ) {
        return ApiResponse.ok(prService.updatePrStatus(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/{id}/observations")
    public ApiResponse<GithubObservation> recordObservation(
            @PathVariable("id") String id,
            @RequestBody PrFollowupApplicationService.RecordObservationCommand cmd
    ) {
        return ApiResponse.ok(prService.recordObservation(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/{id}/observations/{obsId}/resolve")
    public ApiResponse<GithubObservation> resolveObservation(
            @PathVariable("id") String id,
            @PathVariable("obsId") String obsId
    ) {
        return ApiResponse.ok(prService.resolveObservation(AuthContext.requireAccountId(), id, obsId));
    }

    public record SyncPrRequest(String authToken) {
    }

    @PostMapping("/{id}/evaluate")
    public ApiResponse<PrFollowupApplicationService.PrActionEvaluationView> evaluatePrActions(
            @PathVariable("id") String id
    ) {
        return ApiResponse.ok(prService.evaluatePrActions(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/{id}/sync")
    public ApiResponse<SessionPrRef> syncPr(
            @PathVariable("id") String id,
            @RequestBody(required = false) SyncPrRequest req
    ) {
        return ApiResponse.ok(prService.syncPrFromHost(
                AuthContext.requireAccountId(),
                id,
                req == null ? null : req.authToken()
        ));
    }

    @PostMapping("/{id}/auto-review/start")
    public ApiResponse<PrFollowupApplicationService.AutoReviewStartView> startAutoReview(
            @PathVariable("id") String id,
            @RequestBody(required = false) PrFollowupApplicationService.StartAutoReviewCommand cmd
    ) {
        return ApiResponse.ok(prService.startAutoReview(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/{id}/auto-review/complete")
    public ApiResponse<PrFollowupApplicationService.AutoReviewCompleteView> completeAutoReview(
            @PathVariable("id") String id,
            @RequestBody PrFollowupApplicationService.CompleteAutoReviewCommand cmd
    ) {
        return ApiResponse.ok(prService.completeAutoReview(AuthContext.requireAccountId(), id, cmd));
    }
}
