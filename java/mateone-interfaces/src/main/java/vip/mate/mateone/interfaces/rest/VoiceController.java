package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.domain.shared.VoicePricingCalculator;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

@RestController
@RequestMapping("/api/v1/voice")
public class VoiceController {

    public record PricingRequest(
            String model,
            Double audioInputSeconds,
            Double audioOutputSeconds,
            Long textInputTokens,
            Long textOutputTokens
    ) {
    }

    public record RefineRequest(
            String rawTranscript,
            String refinedTranscript
    ) {
    }

    @PostMapping("/pricing")
    public ApiResponse<VoicePricingCalculator.VoiceCostBreakdown> estimatePricing(
            @RequestBody PricingRequest req
    ) {
        AuthContext.requireAccountId();
        var breakdown = VoicePricingCalculator.estimate(new VoicePricingCalculator.VoiceUsage(
                req.model(),
                req.audioInputSeconds() == null ? 0.0 : req.audioInputSeconds(),
                req.audioOutputSeconds() == null ? 0.0 : req.audioOutputSeconds(),
                req.textInputTokens() == null ? 0L : req.textInputTokens(),
                req.textOutputTokens() == null ? 0L : req.textOutputTokens()
        ));
        return ApiResponse.ok(breakdown);
    }

    @PostMapping("/refine")
    public ApiResponse<VoicePricingCalculator.RefinementGuardResult> guardRefinement(
            @RequestBody RefineRequest req
    ) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(VoicePricingCalculator.refineGuard(
                req.rawTranscript(),
                req.refinedTranscript()
        ));
    }
}
