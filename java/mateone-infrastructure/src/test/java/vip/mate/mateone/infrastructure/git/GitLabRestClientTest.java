package vip.mate.mateone.infrastructure.git;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.GitHostingPort;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GitLabRestClientTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final GitHubRestClient github = new GitHubRestClient(mapper);
    private final GitLabRestClient gitlab = new GitLabRestClient(mapper);
    private final CompositeGitHostingClient composite = new CompositeGitHostingClient(github, gitlab);

    @Test
    void parsesNestedGroupMergeRequestUrlsAndRoutesViaComposite() {
        String mrUrl = "https://gitlab.example.com/platform/ai/mateone/-/merge_requests/77/diffs";
        assertTrue(gitlab.supports(mrUrl));
        assertFalse(gitlab.supports("https://github.com/mate-vip/mateone/pull/1"));
        assertTrue(composite.supports(mrUrl));

        GitHostingPort.ParsedPrRef ref = composite.parsePrUrl(mrUrl);
        assertEquals("gitlab", ref.provider());
        assertEquals("gitlab.example.com", ref.host());
        assertEquals("platform/ai/mateone", ref.repoSlug());
        assertEquals(77L, ref.prNumber());
        assertEquals("https://gitlab.example.com/platform/ai/mateone/-/merge_requests/77", ref.normalizedUrl());
    }

    @Test
    void mapsMergeRequestPipelineFailureConflictAndUnresolvedDiscussions() {
        GitHostingPort.ParsedPrRef ref = gitlab.parsePrUrl("https://gitlab.com/mate/mateone/-/merge_requests/19");
        JsonNode mr = mapper.readTree("""
                {
                  "title": "Wire relay protocol",
                  "state": "opened",
                  "has_conflicts": true,
                  "detailed_merge_status": "conflict"
                }
                """);
        JsonNode pipelines = mapper.readTree("[{\"id\": 9001, \"status\": \"failed\"}]");
        JsonNode discussions = mapper.readTree("""
                [
                  { "id": "d1", "notes": [ { "resolvable": true, "resolved": false } ] },
                  { "id": "d2", "notes": [ { "resolvable": true, "resolved": true } ] },
                  { "id": "d3", "notes": [ { "resolvable": false, "resolved": false } ] }
                ]
                """);

        GitHostingPort.PrSnapshot snapshot = gitlab.mapMergeRequestJson(ref, mr, pipelines, discussions);
        assertEquals("gitlab", snapshot.provider());
        assertEquals("open", snapshot.state());
        assertEquals("failure", snapshot.ciStatus());
        assertEquals(Boolean.FALSE, snapshot.mergeable());
        assertEquals(1, snapshot.unresolvedComments());
        assertEquals(List.of("pipeline#9001"), snapshot.failingChecks());
    }
}
