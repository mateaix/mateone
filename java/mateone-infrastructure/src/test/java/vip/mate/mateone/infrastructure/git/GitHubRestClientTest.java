package vip.mate.mateone.infrastructure.git;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.GitHostingPort;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GitHubRestClientTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final GitHubRestClient client = new GitHubRestClient(mapper);

    @Test
    void parsesGitHubDotComAndEnterprisePullUrls() {
        assertTrue(client.supports("https://github.com/mate-vip/mateone/pull/142/files"));
        assertFalse(client.supports("https://gitlab.com/group/proj/-/merge_requests/9"));

        GitHostingPort.ParsedPrRef ref = client.parsePrUrl("https://github.com/mate-vip/mateone/pull/142?w=1");
        assertEquals("github", ref.provider());
        assertEquals("github.com", ref.host());
        assertEquals("mate-vip/mateone", ref.repoSlug());
        assertEquals(142L, ref.prNumber());
        assertEquals("https://github.com/mate-vip/mateone/pull/142", ref.normalizedUrl());
    }

    @Test
    void mapsPullRequestChecksMergeableAndComments() {
        GitHostingPort.ParsedPrRef ref = client.parsePrUrl("https://github.com/mate-vip/mateone/pull/88");
        JsonNode pr = mapper.readTree("""
                {
                  "title": "Add Orca attention machine",
                  "state": "open",
                  "merged": false,
                  "mergeable": false,
                  "review_comments": 2
                }
                """);
        JsonNode checks = mapper.readTree("""
                {
                  "check_runs": [
                    { "name": "cargo-test", "status": "completed", "conclusion": "success" },
                    { "name": "mvn-test", "status": "completed", "conclusion": "failure" }
                  ]
                }
                """);
        JsonNode comments = mapper.readTree("[{\"id\":1},{\"id\":2},{\"id\":3}]");

        GitHostingPort.PrSnapshot snapshot = client.mapPullRequestJson(ref, pr, checks, comments);
        assertEquals("github", snapshot.provider());
        assertEquals("open", snapshot.state());
        assertEquals("failure", snapshot.ciStatus());
        assertEquals(Boolean.FALSE, snapshot.mergeable());
        assertEquals(3, snapshot.unresolvedComments());
        assertEquals(List.of("mvn-test"), snapshot.failingChecks());
    }

    @Test
    void aggregatesPendingAndSuccessCheckRuns() {
        JsonNode pendingChecks = mapper.readTree("""
                {
                  "check_runs": [
                    { "name": "lint", "status": "completed", "conclusion": "success" },
                    { "name": "build", "status": "in_progress", "conclusion": null }
                  ]
                }
                """);
        assertEquals("pending", client.aggregateCiStatus(pendingChecks, null));

        JsonNode greenChecks = mapper.readTree("""
                {
                  "check_runs": [
                    { "name": "lint", "status": "completed", "conclusion": "success" }
                  ]
                }
                """);
        assertEquals("success", client.aggregateCiStatus(greenChecks, null));
    }

    @Test
    void preservesNullMergeableCheckingStateAndSyncsTransition() {
        GitHostingPort.ParsedPrRef ref = client.parsePrUrl("https://github.com/mate-vip/mateone/pull/89");
        JsonNode checkingPr = mapper.readTree("""
                {
                  "title": "Recompute mergeability",
                  "state": "open",
                  "merged": false,
                  "mergeable": null,
                  "mergeable_state": "unknown"
                }
                """);
        GitHostingPort.PrSnapshot pendingSnap = client.mapPullRequestJson(ref, checkingPr, null, null);
        assertEquals("open", pendingSnap.state());
        assertNull(pendingSnap.mergeable());

        JsonNode conflictPr = mapper.readTree("""
                {
                  "title": "Dirty branch",
                  "state": "open",
                  "merged": false,
                  "mergeable": null,
                  "mergeable_state": "dirty"
                }
                """);
        GitHostingPort.PrSnapshot conflictSnap = client.mapPullRequestJson(ref, conflictPr, null, null);
        assertEquals(Boolean.FALSE, conflictSnap.mergeable());
    }
}
