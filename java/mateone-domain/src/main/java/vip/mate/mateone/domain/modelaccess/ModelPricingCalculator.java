package vip.mate.mateone.domain.modelaccess;

/**
 * Pure pricing utility converting token counts + micro-USD/Mtok rates into micro-USD charges.
 */
public final class ModelPricingCalculator {

    private ModelPricingCalculator() {
    }

    public static long computeCostUsdMicros(
            long inputTokens,
            long outputTokens,
            long inputCostPerMtokMicros,
            long outputCostPerMtokMicros
    ) {
        long safeIn = Math.max(0L, inputTokens);
        long safeOut = Math.max(0L, outputTokens);
        long safeInRate = Math.max(0L, inputCostPerMtokMicros);
        long safeOutRate = Math.max(0L, outputCostPerMtokMicros);
        if (safeIn == 0L && safeOut == 0L) {
            return 0L;
        }
        double total = (safeIn * (double) safeInRate + safeOut * (double) safeOutRate) / 1_000_000.0;
        long rounded = (long) Math.ceil(total);
        if (rounded == 0L && ((safeIn > 0L && safeInRate > 0L) || (safeOut > 0L && safeOutRate > 0L))) {
            return 1L;
        }
        return Math.max(0L, rounded);
    }
}
