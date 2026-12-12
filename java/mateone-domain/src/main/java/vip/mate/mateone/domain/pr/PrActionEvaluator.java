package vip.mate.mateone.domain.pr;

import java.util.ArrayList;
import java.util.List;

public final class PrActionEvaluator {

    public record PrActionPlan(
            List<String> actions,
            String priority,
            boolean requiresAgentWakeup
    ) {
    }

    private PrActionEvaluator() {
    }

    public static PrActionPlan evaluate(SessionPrRef pr, List<GithubObservation> observations) {
        List<GithubObservation> obsList = observations == null ? List.of() : observations;
        List<GithubObservation> unresolved = obsList.stream()
                .filter(o -> !o.resolved())
                .toList();

        boolean ciFailed = isFailure(pr.ciStatus())
                || hasUnresolvedType(unresolved, "ci_failure");
        boolean conflict = Boolean.FALSE.equals(pr.mergeable())
                || hasUnresolvedType(unresolved, "merge_conflict");
        boolean reviewComments = hasUnresolvedType(unresolved, "review_comment")
                || hasUnresolvedType(unresolved, "changes_requested");

        List<String> actions = new ArrayList<>();
        if (conflict) {
            actions.add("RESOLVE_MERGE_CONFLICT");
        }
        if (ciFailed) {
            actions.add("FIX_CI_FAILURE");
        }
        if (reviewComments) {
            actions.add("ADDRESS_REVIEW_COMMENTS");
        }

        boolean requiresWakeup = !actions.isEmpty();
        if (!requiresWakeup
                && "open".equalsIgnoreCase(pr.state())
                && "success".equalsIgnoreCase(pr.ciStatus())
                && Boolean.TRUE.equals(pr.mergeable())
                && unresolved.isEmpty()) {
            actions.add("READY_TO_MERGE");
        }

        String priority = (conflict || ciFailed)
                ? "high"
                : (reviewComments ? "medium" : "low");

        return new PrActionPlan(List.copyOf(actions), priority, requiresWakeup);
    }

    private static boolean isFailure(String ciStatus) {
        return "failure".equalsIgnoreCase(ciStatus) || "failed".equalsIgnoreCase(ciStatus);
    }

    private static boolean hasUnresolvedType(List<GithubObservation> unresolved, String type) {
        return unresolved.stream().anyMatch(o -> type.equalsIgnoreCase(o.observationType()));
    }
}
