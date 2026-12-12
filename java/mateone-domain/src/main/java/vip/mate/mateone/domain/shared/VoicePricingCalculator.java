package vip.mate.mateone.domain.shared;

import java.util.Locale;

public final class VoicePricingCalculator {

    private VoicePricingCalculator() {
    }

    public record VoiceUsage(
            String model,
            double audioInputSeconds,
            double audioOutputSeconds,
            long textInputTokens,
            long textOutputTokens
    ) {
    }

    public record VoiceCostBreakdown(
            String model,
            double audioInputUsd,
            double audioOutputUsd,
            double textUsd,
            double totalUsd
    ) {
    }

    public record RefinementGuardResult(
            boolean accepted,
            String finalText,
            String reason
    ) {
    }

    public static VoiceCostBreakdown estimate(VoiceUsage usage) {
        String model = (usage.model() == null || usage.model().isBlank())
                ? "gpt-realtime"
                : usage.model().trim();
        String lower = model.toLowerCase(Locale.ROOT);
        double inPerMin;
        double outPerMin;
        double textInPerMillion;
        double textOutPerMillion;
        if (lower.contains("gemini-live")) {
            inPerMin = 0.015;
            outPerMin = 0.06;
            textInPerMillion = 0.35;
            textOutPerMillion = 1.50;
        } else if (lower.contains("gpt-4o-realtime") || lower.contains("gpt-realtime")) {
            inPerMin = 0.06;
            outPerMin = 0.24;
            textInPerMillion = 5.00;
            textOutPerMillion = 20.00;
        } else {
            inPerMin = 0.04;
            outPerMin = 0.16;
            textInPerMillion = 2.50;
            textOutPerMillion = 10.00;
        }

        double audioIn = (Math.max(0.0, usage.audioInputSeconds()) / 60.0) * inPerMin;
        double audioOut = (Math.max(0.0, usage.audioOutputSeconds()) / 60.0) * outPerMin;
        double text = (Math.max(0L, usage.textInputTokens()) / 1_000_000.0) * textInPerMillion
                + (Math.max(0L, usage.textOutputTokens()) / 1_000_000.0) * textOutPerMillion;
        double total = audioIn + audioOut + text;

        return new VoiceCostBreakdown(
                model,
                round6(audioIn),
                round6(audioOut),
                round6(text),
                round6(total)
        );
    }

    public static RefinementGuardResult refineGuard(String rawTranscript, String refinedTranscript) {
        String raw = rawTranscript == null ? "" : rawTranscript.trim();
        String refined = refinedTranscript == null ? "" : refinedTranscript.trim();
        if (raw.isEmpty()) {
            return new RefinementGuardResult(false, "", "raw transcript is empty");
        }
        if (refined.isEmpty()) {
            return new RefinementGuardResult(false, raw, "refinement produced empty output");
        }
        double ratio = (double) refined.length() / (double) raw.length();
        if (ratio < 0.35 || ratio > 2.5) {
            return new RefinementGuardResult(
                    false,
                    raw,
                    String.format(Locale.ROOT, "length ratio %.2f outside [0.35, 2.50]", ratio)
            );
        }
        return new RefinementGuardResult(true, refined, "accepted");
    }

    private static double round6(double v) {
        return Math.round(v * 1_000_000.0) / 1_000_000.0;
    }
}
