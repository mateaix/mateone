package vip.mate.mateone.infrastructure.git;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.GitHostingPort;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class GitHubRestClient implements GitHostingPort {

    private static final Pattern GITHUB_PR_URL =
            Pattern.compile("^https?://([^/]+)/([^/]+)/([^/]+)/pull/(\\d+)(?:[/?#].*)?$");

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public GitHubRestClient(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    @Override
    public boolean supports(String prUrl) {
        if (prUrl == null) {
            return false;
        }
        return GITHUB_PR_URL.matcher(prUrl.trim()).matches();
    }

    @Override
    public ParsedPrRef parsePrUrl(String prUrl) {
        if (prUrl == null || prUrl.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.git.github_url_required",
                    "GitHub PR URL is required");
        }
        Matcher m = GITHUB_PR_URL.matcher(prUrl.trim());
        if (!m.matches()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.git.github_url_invalid",
                    Map.of("prUrl", String.valueOf(prUrl)),
                    "Invalid GitHub PR URL: " + prUrl);
        }
        String host = m.group(1);
        String owner = m.group(2);
        String repo = m.group(3);
        long number = Long.parseLong(m.group(4));
        String slug = owner + "/" + repo;
        String normalized = "https://" + host + "/" + slug + "/pull/" + number;
        return new ParsedPrRef("github", host, slug, number, normalized);
    }

    @Override
    public PrSnapshot fetchPullRequest(String prUrl, String authToken) {
        ParsedPrRef ref = parsePrUrl(prUrl);
        String apiBase = "github.com".equalsIgnoreCase(ref.host())
                ? "https://api.github.com"
                : "https://" + ref.host() + "/api/v3";
        String prEndpoint = apiBase + "/repos/" + ref.repoSlug() + "/pulls/" + ref.prNumber();
        JsonNode prJson = getJson(prEndpoint, authToken);

        String headSha = prJson.path("head").path("sha").asText("");
        JsonNode checksJson = headSha.isBlank()
                ? null
                : getJson(apiBase + "/repos/" + ref.repoSlug() + "/commits/" + headSha + "/check-runs", authToken);
        JsonNode commentsJson = getJson(apiBase + "/repos/" + ref.repoSlug() + "/pulls/" + ref.prNumber() + "/comments", authToken);

        return mapPullRequestJson(ref, prJson, checksJson, commentsJson);
    }

    public PrSnapshot mapPullRequestJson(
            ParsedPrRef ref,
            JsonNode prJson,
            JsonNode checkRunsJson,
            JsonNode reviewCommentsJson
    ) {
        String title = prJson.path("title").asText("");
        boolean merged = prJson.path("merged").asBoolean(false);
        String rawState = prJson.path("state").asText("open");
        String state = merged ? "merged" : rawState.toLowerCase();

        Boolean mergeable = null;
        if (prJson.has("mergeable") && !prJson.get("mergeable").isNull()) {
            mergeable = prJson.get("mergeable").asBoolean();
        } else if ("dirty".equalsIgnoreCase(prJson.path("mergeable_state").asText(""))) {
            mergeable = Boolean.FALSE;
        }

        List<String> failingChecks = new ArrayList<>();
        String ciStatus = aggregateCiStatus(checkRunsJson, failingChecks);

        int unresolvedComments = 0;
        if (reviewCommentsJson != null && reviewCommentsJson.isArray()) {
            unresolvedComments = reviewCommentsJson.size();
        } else if (prJson.hasNonNull("review_comments")) {
            unresolvedComments = prJson.get("review_comments").asInt(0);
        }

        return new PrSnapshot(
                "github",
                ref.repoSlug(),
                ref.prNumber(),
                ref.normalizedUrl(),
                title,
                state,
                ciStatus,
                mergeable,
                unresolvedComments,
                failingChecks
        );
    }

    public String aggregateCiStatus(JsonNode checkRunsJson, List<String> failingChecksOut) {
        if (checkRunsJson == null || !checkRunsJson.has("check_runs") || !checkRunsJson.get("check_runs").isArray()) {
            return "unknown";
        }
        JsonNode runs = checkRunsJson.get("check_runs");
        if (runs.isEmpty()) {
            return "unknown";
        }
        boolean hasFailure = false;
        boolean hasPending = false;
        for (JsonNode run : runs) {
            String status = run.path("status").asText("");
            String conclusion = run.path("conclusion").asText("");
            String name = run.path("name").asText("check");
            if (!"completed".equalsIgnoreCase(status)) {
                hasPending = true;
            } else if ("failure".equalsIgnoreCase(conclusion)
                    || "timed_out".equalsIgnoreCase(conclusion)
                    || "cancelled".equalsIgnoreCase(conclusion)
                    || "action_required".equalsIgnoreCase(conclusion)) {
                hasFailure = true;
                if (failingChecksOut != null) {
                    failingChecksOut.add(name);
                }
            }
        }
        if (hasFailure) {
            return "failure";
        }
        if (hasPending) {
            return "pending";
        }
        return "success";
    }

    private JsonNode getJson(String url, String authToken) {
        try {
            HttpRequest.Builder req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("Accept", "application/vnd.github+json")
                    .header("X-GitHub-Api-Version", "2022-11-28")
                    .GET();
            if (authToken != null && !authToken.isBlank()) {
                req.header("Authorization", "Bearer " + authToken.trim());
            }
            HttpResponse<String> resp = httpClient.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                throw new DomainException(
                        ErrorCode.UPSTREAM_ERROR,
                        "error.git.github_api_http",
                        Map.of("status", String.valueOf(resp.statusCode())),
                        "GitHub API HTTP " + resp.statusCode());
            }
            return objectMapper.readTree(resp.body());
        } catch (DomainException e) {
            throw e;
        } catch (Exception e) {
            throw new DomainException(
                    ErrorCode.UPSTREAM_ERROR,
                    "error.git.github_call_failed",
                    Map.of("detail", String.valueOf(e.getMessage())),
                    "GitHub REST call failed: " + e.getMessage());
        }
    }
}
