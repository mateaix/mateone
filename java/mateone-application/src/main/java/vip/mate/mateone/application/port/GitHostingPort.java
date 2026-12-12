package vip.mate.mateone.application.port;

import java.util.List;

public interface GitHostingPort {

    record ParsedPrRef(
            String provider,
            String host,
            String repoSlug,
            long prNumber,
            String normalizedUrl
    ) {
    }

    record PrSnapshot(
            String provider,
            String repoSlug,
            long prNumber,
            String prUrl,
            String title,
            String state,
            String ciStatus,
            Boolean mergeable,
            int unresolvedComments,
            List<String> failingChecks
    ) {
    }

    boolean supports(String prUrl);

    ParsedPrRef parsePrUrl(String prUrl);

    PrSnapshot fetchPullRequest(String prUrl, String authToken);
}
