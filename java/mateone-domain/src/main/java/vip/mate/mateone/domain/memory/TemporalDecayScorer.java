package vip.mate.mateone.domain.memory;

public final class TemporalDecayScorer {

    private static final double MS_PER_DAY = 86_400_000.0;

    private TemporalDecayScorer() {
    }

    public static double decayFactor(long updatedAtMs, long nowMs, double halfLifeDays) {
        if (halfLifeDays <= 0.0 || nowMs <= updatedAtMs) {
            return 1.0;
        }
        double ageDays = (nowMs - updatedAtMs) / MS_PER_DAY;
        return Math.pow(0.5, ageDays / halfLifeDays);
    }

    public static double combinedScore(
            double hybridScore,
            long updatedAtMs,
            long nowMs,
            double halfLifeDays,
            double graphBoost
    ) {
        double decayed = hybridScore * (0.35 + 0.65 * decayFactor(updatedAtMs, nowMs, halfLifeDays));
        return decayed + Math.max(0.0, graphBoost);
    }
}
