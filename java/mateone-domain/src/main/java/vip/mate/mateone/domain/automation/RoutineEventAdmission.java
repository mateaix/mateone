package vip.mate.mateone.domain.automation;

/**
 * Cindy parity workspace trust, automation consent, and cooldown admission gate.
 */
public final class RoutineEventAdmission {

    public record AdmissionRequest(
            String workspaceId,
            String eventKey,
            Boolean workspaceTrusted,
            Boolean consentGranted,
            Long nowEpochMillis,
            Long lastFiredAtMillis,
            Long cooldownMs
    ) {
    }

    public record AdmissionDecision(
            boolean admitted,
            String reason
    ) {
    }

    private RoutineEventAdmission() {
    }

    public static AdmissionDecision evaluate(AdmissionRequest req) {
        if (req == null) {
            return new AdmissionDecision(false, "Missing admission request");
        }
        if (!Boolean.TRUE.equals(req.workspaceTrusted())) {
            return new AdmissionDecision(false, "Workspace is not trusted");
        }
        if (!Boolean.TRUE.equals(req.consentGranted())) {
            return new AdmissionDecision(false, "Project automation consent not granted");
        }
        long now = req.nowEpochMillis() != null ? req.nowEpochMillis() : System.currentTimeMillis();
        long cooldown = req.cooldownMs() != null ? Math.max(0L, req.cooldownMs()) : 0L;
        if (req.lastFiredAtMillis() != null && cooldown > 0L && (now - req.lastFiredAtMillis()) < cooldown) {
            return new AdmissionDecision(false, "Event suppressed by cooldown window");
        }
        return new AdmissionDecision(true, "Admitted");
    }
}
