package vip.mate.mateone.domain.automation;

public record GoalVerdict(
        String outcome,
        int progressPct,
        String rationale,
        long evaluatedAt
) {
    public boolean isTerminal() {
        return "achieved".equalsIgnoreCase(outcome)
                || "failed".equalsIgnoreCase(outcome)
                || "blocked".equalsIgnoreCase(outcome);
    }

    public String toJson() {
        String safeRationale = rationale == null ? "" : rationale.replace("\"", "'");
        return "{\"outcome\":\"" + outcome + "\",\"progressPct\":" + progressPct
                + ",\"rationale\":\"" + safeRationale + "\",\"evaluatedAt\":" + evaluatedAt + "}";
    }
}
