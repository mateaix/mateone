package vip.mate.mateone.domain.orca;

/**
 * Cindy-parity single source of truth for Orca worker attention state.
 * A worker needs attention only when an unacknowledged report/block/error exists
 * (NEVER OR-ed with `status == "done"` once acknowledged via `attentionAckAt`).
 */
public final class OrcaWorkerAttention {

    private OrcaWorkerAttention() {
    }

    public static boolean needsAttention(String status, long updatedAtMs, Long attentionAckAtMs, String lastReportText) {
        long ack = attentionAckAtMs != null ? attentionAckAtMs : 0L;
        if ("blocked".equalsIgnoreCase(status) || "error".equalsIgnoreCase(status)) {
            return ack == 0L || updatedAtMs > ack;
        }
        boolean hasReport = lastReportText != null && !lastReportText.isBlank();
        return hasReport && updatedAtMs > ack;
    }
}
